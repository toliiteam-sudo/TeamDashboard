const {
  sequelize,
  Release,
  ReleaseTicket,
  Ticket,
  TicketCounter,
  Project,
  User,
  Activity,
} = require('../models/sql');
const { serializeRelease } = require('../utils/sqlSerializers');
const { authorizeProjectForRecord } = require('../middleware/projectContext');
const {
  formatTimeLabel,
  getWorkspacePreferences,
  notifyTeam,
} = require('../utils/notificationHelper');
const {
  emitReleasePublishedEvent,
  emitReleaseArchivedEvent,
} = require('../services/whatsappEventService');

const TRANSIENT_MYSQL_CODES = new Set([1205, 1213, 8028, 9007]);
const TRANSIENT_MYSQL_NAMES = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);

const isTransientLockError = (err) => {
  const parent = err?.parent || err?.original || err;
  const msg = String(parent?.sqlMessage || parent?.message || err?.message || '').toLowerCase();
  return (
    TRANSIENT_MYSQL_CODES.has(parent?.errno) ||
    TRANSIENT_MYSQL_NAMES.has(parent?.code) ||
    msg.includes('write conflict') ||
    msg.includes('try again later') ||
    msg.includes('deadlock')
  );
};

const runTransactionWithRetry = async (fn, maxAttempts = 5) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await sequelize.transaction(fn);
    } catch (err) {
      if (!isTransientLockError(err) || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 20 * attempt + Math.floor(Math.random() * 25);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
};

const getReleases = async (req, res, next) => {
  try {
    const projectId = req.project.id;
    const releases = await Release.findAll({
      where: { projectId },
      include: [
        { model: User, as: 'createdBy' },
        {
          model: ReleaseTicket,
          as: 'releaseTicketLinks',
          include: [
            {
              model: Ticket,
              as: 'ticket',
              attributes: ['id', 'projectId', 'ticketId'],
            },
          ],
        },
      ],
      order: [['buildNumber', 'DESC']],
    });
    res.json({ releases: releases.map(serializeRelease) });
  } catch (err) {
    next(err);
  }
};

const getReleaseById = async (req, res, next) => {
  try {
    const releaseId = Number(req.params.id);
    if (!Number.isInteger(releaseId) || releaseId <= 0) {
      return res.status(404).json({ message: 'Release not found.' });
    }

    const release = await Release.findByPk(releaseId, {
      include: [
        { model: User, as: 'createdBy' },
        {
          model: ReleaseTicket,
          as: 'releaseTicketLinks',
          include: [
            {
              model: Ticket,
              as: 'ticket',
              attributes: ['id', 'projectId', 'ticketId', 'title', 'status', 'priority'],
            },
          ],
        },
      ],
    });

    if (!release) {
      return res.status(404).json({ message: 'Release not found.' });
    }

    await authorizeProjectForRecord(req, release.projectId);

    const sortedLinks = [...(release.releaseTicketLinks || [])].sort(
      (a, b) => a.position - b.position
    );
    const orderedTickets = sortedLinks
      .map((l) => l.ticket)
      .filter((t) => t && Number(t.projectId) === Number(release.projectId))
      .map((t) => ({
        _id: String(t.id),
        id: t.id,
        projectId: t.projectId,
        ticketId: t.ticketId,
        title: t.title,
        status: t.status,
        priority: t.priority,
      }));

    res.json({
      release: serializeRelease(release),
      linkedTickets: orderedTickets,
    });
  } catch (err) {
    next(err);
  }
};

const createRelease = async (req, res, next) => {
  try {
    const {
      name,
      version,
      buildNumber,
      platform = 'Android',
      framework = 'Flutter',
      apkUrl = '#',
      releaseNotes = '',
      markAsCurrent = true,
      linkedTickets = [],
    } = req.body;

    if (!version || !String(version).trim()) {
      return res.status(400).json({ message: 'Version is required.' });
    }

    const hasExplicitBuild =
      buildNumber !== undefined && buildNumber !== null && String(buildNumber).trim() !== '';
    let explicitBuildNum = null;
    if (hasExplicitBuild) {
      explicitBuildNum = Number(buildNumber);
      if (!Number.isInteger(explicitBuildNum) || explicitBuildNum <= 0) {
        return res.status(400).json({ message: 'Build number must be a positive integer.' });
      }
    }

    const project = req.project;
    const counterKey = `project:${project.id}:releases`;

    const releaseId = await runTransactionWithRetry(async (t) => {
      const lockedProject = await Project.findByPk(project.id, {
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      if (!lockedProject || lockedProject.status === 'Archived') {
        const err = new Error(
          'Archived projects are read-only and cannot accept new memberships or work.'
        );
        err.statusCode = 409;
        throw err;
      }

      let counterRow = await TicketCounter.findByPk(counterKey, {
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      if (!counterRow) {
        await sequelize.query(
          `INSERT IGNORE INTO ticket_counters (counter_key, last_sequence)
           SELECT :counterKey, COALESCE(MAX(build_number), 0)
           FROM releases
           WHERE project_id = :projectId`,
          {
            replacements: { counterKey, projectId: project.id },
            transaction: t,
          }
        );
        counterRow = await TicketCounter.findByPk(counterKey, {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
      }

      const resolvedBuildNumber = hasExplicitBuild
        ? explicitBuildNum
        : Number(counterRow.lastSequence) + 1;

      if (resolvedBuildNumber > Number(counterRow.lastSequence)) {
        await counterRow.update({ lastSequence: resolvedBuildNumber }, { transaction: t });
      }

      if (markAsCurrent) {
        await Release.update(
          { isCurrent: false, status: 'Archived' },
          { where: { projectId: project.id }, transaction: t }
        );
      }

      const created = await Release.create(
        {
          projectId: project.id,
          name: name?.trim() || `${project.projectKey} v${String(version).trim()}`,
          version: String(version).trim(),
          buildNumber: resolvedBuildNumber,
          platform,
          framework,
          releaseDate: new Date(),
          status: markAsCurrent ? 'Current' : 'Archived',
          isCurrent: Boolean(markAsCurrent),
          apkSource: 'Google Drive · restricted team link',
          apkUrl: apkUrl || '#',
          releaseNotes,
          checklistNote: `Install build ${resolvedBuildNumber} from the team Drive link. Confirm the app version before reproducing a ticket. Updates to ticket verification belong in the individual QA handoff.`,
          createdById: req.user.id,
        },
        { transaction: t }
      );

      if (Array.isArray(linkedTickets) && linkedTickets.length > 0) {
        const uniqueCodes = [
          ...new Set(
            linkedTickets.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
          ),
        ];
        if (uniqueCodes.length > 0) {
          const ticketRows = await Ticket.findAll({
            where: { ticketId: uniqueCodes },
            attributes: ['id', 'ticketId', 'projectId'],
            transaction: t,
          });
          const crossProject = ticketRows.find(
            (row) => Number(row.projectId) !== Number(project.id)
          );
          if (crossProject) {
            const err = new Error(
              `Ticket ${crossProject.ticketId} belongs to another project and cannot be linked to this release.`
            );
            err.statusCode = 400;
            throw err;
          }

          const byCode = Object.fromEntries(
            ticketRows.map((row) => [row.ticketId.toUpperCase(), row.id])
          );
          for (let i = 0; i < uniqueCodes.length; i += 1) {
            const tid = byCode[uniqueCodes[i]];
            if (tid) {
              await ReleaseTicket.create(
                { releaseId: created.id, ticketId: tid, position: i },
                { transaction: t }
              );
            }
          }
        }
      }

      const now = new Date();
      await Activity.create(
        {
          projectId: project.id,
          actorId: req.user.id,
          action: 'released',
          ticketRefId: null,
          ticketCode: `Build ${resolvedBuildNumber}`,
          description: `${req.user.name} published ${created.name} (Build ${resolvedBuildNumber})`,
          displayTime: formatTimeLabel(now),
        },
        { transaction: t }
      );

      const prefs = await getWorkspacePreferences(t);
      if (prefs.prefRelease) {
        await notifyTeam({
          projectId: project.id,
          actorId: req.user.id,
          category: 'APK release',
          title: `${req.user.name} published ${created.name}.`,
          message: `Build ${resolvedBuildNumber} (${platform}) is ready for testing.`,
          subLabel: `Build ${resolvedBuildNumber} · ${platform}`,
          ticketCode: '',
          actionUrl: `/releases/${created.id}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      }

      return created.id;
    });

    const populated = await Release.findByPk(releaseId, {
      include: [
        { model: User, as: 'createdBy' },
        {
          model: ReleaseTicket,
          as: 'releaseTicketLinks',
          include: [{ model: Ticket, as: 'ticket', attributes: ['id', 'ticketId'] }],
        },
      ],
    });

    const linkedCodes = (populated?.releaseTicketLinks || [])
      .map((l) => l.ticket?.ticketId)
      .filter(Boolean);
    await emitReleasePublishedEvent({
      release: populated,
      linkedTicketCodes: linkedCodes,
      actor: req.user,
    });

    res.status(201).json({ release: serializeRelease(populated) });
  } catch (err) {
    next(err);
  }
};

const archiveRelease = async (req, res, next) => {
  try {
    const releaseId = Number(req.params.id);
    if (!Number.isInteger(releaseId) || releaseId <= 0) {
      return res.status(404).json({ message: 'Release not found.' });
    }

    const release = await Release.findByPk(releaseId, {
      include: [
        { model: User, as: 'createdBy' },
        {
          model: ReleaseTicket,
          as: 'releaseTicketLinks',
          include: [{ model: Ticket, as: 'ticket', attributes: ['id', 'ticketId'] }],
        },
      ],
    });

    if (!release) {
      return res.status(404).json({ message: 'Release not found.' });
    }

    const { capabilities } = await authorizeProjectForRecord(req, release.projectId, {
      requireActive: true,
    });
    if (!capabilities.canWriteWork) {
      return res.status(403).json({ message: 'Read-only project members cannot archive releases.' });
    }

    await release.update({ status: 'Archived', isCurrent: false });
    await emitReleaseArchivedEvent({ release, actor: req.user });
    res.json({ release: serializeRelease(release) });
  } catch (err) {
    next(err);
  }
};

module.exports = { getReleases, getReleaseById, createRelease, archiveRelease };
