const { Op } = require('sequelize');
const {
  Ticket,
  TicketAssignee,
  User,
  Release,
  Activity,
  ProjectMember,
} = require('../models/sql');
const {
  serializeTicket,
  serializeUser,
  serializeRelease,
  serializeActivity,
} = require('../utils/sqlSerializers');
const { buildMemberWorkload } = require('../utils/workloadStats');

const getDashboardData = async (req, res, next) => {
  try {
    const projectId = req.project.id;
    const referenceNow = new Date();
    referenceNow.setUTCHours(0, 0, 0, 0);
    const endOfToday = new Date(referenceNow);
    endOfToday.setUTCHours(23, 59, 59, 999);

    const [allTicketsRaw, membershipsRaw, latestReleaseRaw, recentActivitiesRaw] =
      await Promise.all([
        Ticket.findAll({
          where: { projectId, status: { [Op.ne]: 'DRAFT' } },
          include: [
            { model: User, as: 'reporter' },
            {
              model: TicketAssignee,
              as: 'assigneeLinks',
              include: [{ model: User, as: 'user' }],
            },
          ],
          order: [
            ['updatedAt', 'DESC'],
            ['sequenceNumber', 'DESC'],
          ],
        }),
        ProjectMember.findAll({
          where: { projectId },
          include: [
            {
              model: User,
              as: 'user',
              where: { isActive: true },
            },
          ],
          order: [['userId', 'ASC']],
        }),
        Release.findOne({
          where: { projectId, isCurrent: true },
          include: [{ model: User, as: 'createdBy' }],
          order: [['buildNumber', 'DESC']],
        }),
        Activity.findAll({
          where: { projectId },
          include: [{ model: User, as: 'actor' }],
          order: [['createdAt', 'DESC']],
          limit: 4,
        }),
      ]);

    const allTickets = allTicketsRaw.map(serializeTicket);
    const users = membershipsRaw.map((m) => serializeUser(m.user)).filter(Boolean);

    const statusCounts = {
      TODO: 0,
      'IN PROGRESS': 0,
      DONE: 0,
      VERIFIED: 0,
    };

    let overdueCount = 0;
    allTickets.forEach((t) => {
      if (statusCounts[t.status] !== undefined) {
        statusCounts[t.status] += 1;
      }
      if (t.deadline && new Date(t.deadline) < referenceNow && t.status !== 'VERIFIED') {
        overdueCount += 1;
      }
    });

    const { members } = buildMemberWorkload(users, allTickets, referenceNow);
    const workload = members.map((m) => ({
      user: m.user,
      count: m.stats.totalTasks,
      activeTasks: m.stats.activeTasks,
      completedTasks: m.stats.completedTasks,
      totalTasks: m.stats.totalTasks,
    }));

    const upcomingDeadlines = allTickets
      .filter((t) => t.deadline && t.status !== 'VERIFIED')
      .sort((a, b) => new Date(a.deadline) - new Date(b.deadline))
      .slice(0, 3);

    const recentTickets = [...allTickets]
      .sort((a, b) => b.sequenceNumber - a.sequenceNumber)
      .slice(0, 3);

    const myUserId = Number(req.user?.id || 0);
    const myTickets = allTickets.filter((t) =>
      (t.assignees || []).some((a) => Number(a.id) === myUserId)
    );
    const myTasks = {
      totalAssignedActive: myTickets.filter((t) => t.status !== 'VERIFIED').length,
      inProgress: myTickets.filter((t) => t.status === 'IN PROGRESS').length,
      dueToday: myTickets.filter(
        (t) =>
          t.deadline &&
          t.status !== 'VERIFIED' &&
          new Date(t.deadline) >= referenceNow &&
          new Date(t.deadline) <= endOfToday
      ).length,
      overdue: myTickets.filter(
        (t) => t.deadline && t.status !== 'VERIFIED' && new Date(t.deadline) < referenceNow
      ).length,
      completed: myTickets.filter(
        (t) => t.status === 'DONE' || t.status === 'VERIFIED'
      ).length,
    };

    const projectProgress = {
      total: allTickets.length,
      todo: statusCounts.TODO,
      inProgress: statusCounts['IN PROGRESS'],
      done: statusCounts.DONE,
      verified: statusCounts.VERIFIED,
      completionPercent:
        allTickets.length > 0
          ? Math.round((statusCounts.VERIFIED / allTickets.length) * 100)
          : 0,
    };

    res.json({
      project: {
        id: req.project.id,
        projectKey: req.project.projectKey,
        name: req.project.name,
        status: req.project.status,
      },
      kpis: {
        total: allTickets.length,
        todo: statusCounts.TODO,
        inProgress: statusCounts['IN PROGRESS'],
        done: statusCounts.DONE,
        verified: statusCounts.VERIFIED,
        overdue: overdueCount,
      },
      myTasks,
      projectProgress,
      distribution: [
        { key: 'TODO', label: 'TODO', count: statusCounts.TODO },
        { key: 'IN PROGRESS', label: 'IN PROGRESS', count: statusCounts['IN PROGRESS'] },
        { key: 'DONE', label: 'DONE', count: statusCounts.DONE },
        { key: 'VERIFIED', label: 'VERIFIED', count: statusCounts.VERIFIED },
      ],
      workload,
      recentActivities: recentActivitiesRaw.map(serializeActivity),
      latestRelease: serializeRelease(latestReleaseRaw),
      upcomingDeadlines,
      recentTickets,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = { getDashboardData };
