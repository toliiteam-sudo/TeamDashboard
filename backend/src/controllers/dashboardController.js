const { Op } = require('sequelize');
const {
  Ticket,
  TicketAssignee,
  User,
  Release,
  Activity,
} = require('../models/sql');
const {
  serializeTicket,
  serializeUser,
  serializeRelease,
  serializeActivity,
} = require('../utils/sqlSerializers');
const { buildMemberWorkload } = require('../utils/workloadStats');

const getDashboardData = async (_req, res, next) => {
  try {
    const referenceNow = new Date();
    referenceNow.setUTCHours(0, 0, 0, 0);

    const [allTicketsRaw, usersRaw, latestReleaseRaw, recentActivitiesRaw] =
      await Promise.all([
        Ticket.findAll({
          where: { status: { [Op.ne]: 'DRAFT' } },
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
        User.findAll({
          where: { isActive: true },
          order: [['id', 'ASC']],
        }),
        Release.findOne({
          where: { isCurrent: true },
          include: [{ model: User, as: 'createdBy' }],
          order: [['buildNumber', 'DESC']],
        }),
        Activity.findAll({
          include: [{ model: User, as: 'actor' }],
          order: [['createdAt', 'DESC']],
          limit: 4,
        }),
      ]);

    const allTickets = allTicketsRaw.map(serializeTicket);
    const users = usersRaw.map(serializeUser);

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

    res.json({
      kpis: {
        total: allTickets.length,
        todo: statusCounts.TODO,
        inProgress: statusCounts['IN PROGRESS'],
        done: statusCounts.DONE,
        verified: statusCounts.VERIFIED,
        overdue: overdueCount,
      },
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
