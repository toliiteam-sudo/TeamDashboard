const {
  sequelize,
  Release,
  ReleaseTicket,
  Ticket,
  User,
  Activity,
} = require('../models/sql');
const { serializeRelease } = require('../utils/sqlSerializers');
const {
  formatTimeLabel,
  getWorkspacePreferences,
  notifyUsers,
} = require('../utils/notificationHelper');
const {
  emitReleasePublishedEvent,
  emitReleaseArchivedEvent,
} = require('../services/whatsappEventService');

const getReleases = async (_req, res, next) => {
  try {
    const releases = await Release.findAll({
      include: [
        { model: User, as: 'createdBy' },
        {
          model: ReleaseTicket,
          as: 'releaseTicketLinks',
          include: [{ model: Ticket, as: 'ticket', attributes: ['id', 'ticketId'] }],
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
              attributes: ['id', 'ticketId', 'title', 'status', 'priority'],
            },
          ],
        },
      ],
    });

    if (!release) {
      return res.status(404).json({ message: 'Release not found.' });
    }

    const sortedLinks = [...(release.releaseTicketLinks || [])].sort(
      (a, b) => a.position - b.position
    );
    let orderedTickets = sortedLinks
      .map((l) => l.ticket)
      .filter(Boolean)
      .map((t) => ({
        _id: String(t.id),
        id: t.id,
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

    if (!version || !buildNumber) {
      return res.status(400).json({ message: 'Version and build number are required.' });
    }

    const releaseId = await sequelize.transaction(async (t) => {
      if (markAsCurrent) {
        await Release.update(
          { isCurrent: false, status: 'Archived' },
          { where: {}, transaction: t }
        );
      }

      const created = await Release.create(
        {
          name: name?.trim() || `TOLII v${version.trim()}`,
          version: version.trim(),
          buildNumber: Number(buildNumber),
          platform,
          framework,
          releaseDate: new Date(),
          status: markAsCurrent ? 'Current' : 'Archived',
          isCurrent: Boolean(markAsCurrent),
          apkSource: 'Google Drive · restricted team link',
          apkUrl: apkUrl || '#',
          releaseNotes,
          checklistNote: `Install build ${Number(
            buildNumber
          )} from the team Drive link. Confirm the app version before reproducing a ticket. Updates to ticket verification belong in the individual QA handoff.`,
          createdById: req.user.id,
        },
        { transaction: t }
      );

      if (Array.isArray(linkedTickets) && linkedTickets.length > 0) {
        const ticketRows = await Ticket.findAll({
          where: { ticketId: linkedTickets },
          transaction: t,
        });
        const byCode = Object.fromEntries(ticketRows.map((row) => [row.ticketId, row.id]));
        for (let i = 0; i < linkedTickets.length; i += 1) {
          const tid = byCode[linkedTickets[i]];
          if (tid) {
            await ReleaseTicket.create(
              { releaseId: created.id, ticketId: tid, position: i },
              { transaction: t }
            );
          }
        }
      }

      const now = new Date();
      await Activity.create(
        {
          actorId: req.user.id,
          action: 'released',
          ticketRefId: null,
          ticketCode: `Build ${Number(buildNumber)}`,
          description: `${req.user.name} published ${created.name} (Build ${Number(buildNumber)})`,
          displayTime: formatTimeLabel(now),
        },
        { transaction: t }
      );

      const prefs = await getWorkspacePreferences(t);
      if (prefs.prefRelease) {
        const activeUsers = await User.findAll({
          where: { isActive: true },
          attributes: ['id'],
          transaction: t,
        });
        await notifyUsers({
          userIds: activeUsers.map((u) => u.id),
          actorId: req.user.id,
          category: 'APK release',
          title: `${req.user.name} published ${created.name}.`,
          message: `Build ${Number(buildNumber)} (${platform}) is ready for testing.`,
          subLabel: `Build ${Number(buildNumber)} · ${platform}`,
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

    await release.update({ status: 'Archived', isCurrent: false });
    await emitReleaseArchivedEvent({ release, actor: req.user });
    res.json({ release: serializeRelease(release) });
  } catch (err) {
    next(err);
  }
};

module.exports = { getReleases, getReleaseById, createRelease, archiveRelease };
