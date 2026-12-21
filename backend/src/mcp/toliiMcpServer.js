const { z } = require('zod');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { Op } = require('sequelize');

const {
  Ticket,
  TicketAssignee,
  User,
  Project,
} = require('../models/sql');
const {
  requireProjectAccess,
  authorizeProjectForRecord,
  getAuthorizedProjectIdsForUser,
} = require('../middleware/projectContext');
const {
  assertProjectAllowedByCredential,
  isProjectAllowedByCredential,
} = require('../middleware/mcpAuth');
const { isGlobalAdmin } = require('../utils/rolePermissions');
const projectController = require('../controllers/projectController');
const ticketController = require('../controllers/ticketController');
const dashboardController = require('../controllers/dashboardController');
const userController = require('../controllers/userController');
const {
  buildTicketDashboardUrl,
  runControllerChain,
  resolveProjectForMcp,
  resolveProjectUserIdentifiers,
  compactTicket,
  executeMcpTool,
} = require('./controllerBridge');

const TICKET_TYPE_VALUES = ['Bug', 'Feature', 'Suggestion', 'Task', 'QA', 'Epic', 'Story', 'Subtask'];
const TICKET_PRIORITY_VALUES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const TICKET_STATUS_VALUES = ['DRAFT', 'TODO', 'IN PROGRESS', 'DONE', 'VERIFIED'];
const LINK_TYPE_VALUES = ['relates_to', 'blocks', 'is_blocked_by', 'duplicates'];
const TICKET_CODE_REGEX = /^[A-Z0-9]{2,16}-\d+$/i;

const requireWritePermission = (req, res, next) => {
  if (!req.projectCapabilities?.canWriteWork) {
    return res.status(403).json({ message: 'Read-only project members cannot modify tickets.' });
  }
  return next();
};

async function findTicketSummaryForAuth(rawParam) {
  const raw = String(rawParam || '').trim();
  if (!raw) return null;
  if (TICKET_CODE_REGEX.test(raw)) {
    return Ticket.findOne({
      where: { ticketId: raw.toUpperCase() },
      attributes: ['id', 'ticketId', 'projectId', 'type', 'status'],
    });
  }
  const numId = Number(raw);
  if (Number.isInteger(numId) && numId > 0) {
    return Ticket.findByPk(numId, {
      attributes: ['id', 'ticketId', 'projectId', 'type', 'status'],
    });
  }
  return null;
}

async function ensureCredentialAllowsTicketProject(mcpContext, ticketParam, auditMeta) {
  const row = await findTicketSummaryForAuth(ticketParam);
  if (!row) {
    const err = new Error(`Ticket '${ticketParam}' not found.`);
    err.statusCode = 404;
    throw err;
  }
  assertProjectAllowedByCredential(mcpContext, row.projectId);
  if (auditMeta) {
    auditMeta.projectId = row.projectId;
    auditMeta.targetRef = row.ticketId;
  }
  return row;
}

function createToliiMcpServer(mcpContext) {
  const server = new McpServer(
    {
      name: 'tolii-team-dashboard-mcp',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // =========================================================================
  // A. PROJECT TOOLS
  // =========================================================================

  server.registerTool(
    'list_projects',
    {
      title: 'List Projects',
      description: 'List active or archived TOLII projects accessible to your account and MCP token.',
      inputSchema: {
        includeArchived: z.boolean().optional().describe('Include archived projects (default true).'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ includeArchived = true }) =>
      executeMcpTool(
        { mcpContext, toolName: 'list_projects', scope: 'read', actionType: 'read' },
        async () => {
          const result = await runControllerChain([projectController.listProjects], {
            method: 'GET',
            user: mcpContext.user,
          });
          let projects = (result.body?.projects || []).filter((p) =>
            isProjectAllowedByCredential(mcpContext, p.id)
          );
          if (!includeArchived) {
            projects = projects.filter((p) => p.status !== 'Archived');
          }
          return {
            total: projects.length,
            projects: projects.map((p) => ({
              id: p.id,
              projectKey: p.projectKey,
              name: p.name,
              status: p.status,
              defaultPriority: p.defaultPriority,
              modules: p.modules || [],
              role: p.myRole || null,
            })),
          };
        }
      )
  );

  server.registerTool(
    'get_project',
    {
      title: 'Get Project',
      description: 'Get details for a specific project by projectKey (e.g. TOLII) or numeric ID.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).describe('Project key (e.g. TOLII) or numeric ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_project', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, project);
          auditMeta.projectId = proj.id;
          auditMeta.targetRef = proj.projectKey;

          const result = await runControllerChain(
            [requireProjectAccess({ source: 'param' }), projectController.getProjectById],
            {
              method: 'GET',
              user: mcpContext.user,
              params: { projectId: String(proj.id) },
            }
          );
          return { project: result.body.project };
        }
      )
  );

  server.registerTool(
    'get_project_members',
    {
      title: 'Get Project Members',
      description: 'List all members assigned to a project along with their project role and capabilities.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional().describe('Project key or ID (auto-selected if only one project is accessible).'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_project_members', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, project);
          auditMeta.projectId = proj.id;
          auditMeta.targetRef = proj.projectKey;

          const result = await runControllerChain(
            [requireProjectAccess({ source: 'param' }), projectController.listProjectMembers],
            {
              method: 'GET',
              user: mcpContext.user,
              params: { projectId: String(proj.id) },
            }
          );
          return {
            project: { id: proj.id, projectKey: proj.projectKey, name: proj.name },
            members: result.body?.members || [],
          };
        }
      )
  );

  server.registerTool(
    'get_project_details',
    {
      title: 'Get Project Details',
      description: 'Get full project overview: metadata, members, KPI stats, and latest release.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional().describe('Project key or ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_project_details', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, project);
          auditMeta.projectId = proj.id;
          auditMeta.targetRef = proj.projectKey;

          const [projRes, memRes, dashRes] = await Promise.all([
            runControllerChain(
              [requireProjectAccess({ source: 'param' }), projectController.getProjectById],
              { method: 'GET', user: mcpContext.user, params: { projectId: String(proj.id) } }
            ),
            runControllerChain(
              [requireProjectAccess({ source: 'param' }), projectController.listProjectMembers],
              { method: 'GET', user: mcpContext.user, params: { projectId: String(proj.id) } }
            ),
            runControllerChain(
              [requireProjectAccess({ source: 'context' }), dashboardController.getDashboardData],
              {
                method: 'GET',
                user: mcpContext.user,
                query: { projectId: String(proj.id) },
                headers: { 'x-project-id': String(proj.id) },
              }
            ),
          ]);

          return {
            project: projRes.body.project,
            members: memRes.body?.members || [],
            kpis: dashRes.body?.kpis || {},
            projectProgress: dashRes.body?.projectProgress || null,
            latestRelease: dashRes.body?.latestRelease || null,
          };
        }
      )
  );

  // =========================================================================
  // B. TICKET TOOLS
  // =========================================================================

  server.registerTool(
    'create_ticket',
    {
      title: 'Create Ticket',
      description:
        'Create a new ticket in a TOLII project (Bug, Feature, Suggestion, Task, QA, Epic, Story, Subtask). Preserves project counter, assignees, notifications, and WhatsApp alerts.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional().describe('Project key (e.g. TOLII) or ID.'),
        title: z.string().min(1).max(255).describe('Short ticket summary title.'),
        description: z.string().min(1).describe('Detailed ticket description (plain text or safe HTML).'),
        type: z.enum(TICKET_TYPE_VALUES).optional().default('Bug').describe('Issue type (default Bug).'),
        priority: z.enum(TICKET_PRIORITY_VALUES).optional().default('HIGH').describe('Priority: LOW, MEDIUM, HIGH, CRITICAL.'),
        module: z.string().optional().describe('Project module name (must match project modules when configured).'),
        assignees: z.array(z.union([z.string(), z.number()])).optional().describe('Assignee user IDs, emails, or names (e.g. ["Hetal"]).'),
        parentTicketId: z.union([z.string(), z.number()]).optional().describe('Optional parent ticket code (e.g. TOLII-010) or numeric ID.'),
        deadline: z.string().optional().describe('Optional due date in ISO YYYY-MM-DD format.'),
        isDraft: z.boolean().optional().default(false).describe('Create as DRAFT instead of publishing immediately.'),
        expectedBehaviour: z.string().optional(),
        actualBehaviour: z.string().optional(),
        stepsToReproduce: z.string().optional(),
        device: z.string().optional(),
        operatingSystem: z.string().optional(),
        appVersion: z.string().optional(),
        idempotencyKey: z.string().max(128).optional().describe('Optional unique key to prevent duplicate tickets on client retry.'),
      },
      annotations: { destructiveHint: false },
    },
    async (args) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'create_ticket',
          scope: 'write',
          actionType: 'write',
          idempotencyKey: args.idempotencyKey,
        },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, args.project);
          auditMeta.projectId = proj.id;

          const assigneeIds = args.assignees
            ? await resolveProjectUserIdentifiers(proj.id, args.assignees)
            : [];

          let defaultModule = args.module;
          if (!defaultModule) {
            const mods = Array.isArray(proj.modules) ? proj.modules : [];
            defaultModule = mods.length > 0 ? mods[0] : 'General';
          }

          const result = await runControllerChain(
            [
              requireProjectAccess({ source: 'context', requireActive: true }),
              requireWritePermission,
              ticketController.createTicket,
            ],
            {
              method: 'POST',
              user: mcpContext.user,
              query: { projectId: String(proj.id) },
              headers: { 'x-project-id': String(proj.id) },
              body: {
                title: args.title,
                description: args.description,
                type: args.type,
                priority: args.priority,
                module: defaultModule,
                assignees: assigneeIds,
                parentId: args.parentTicketId || null,
                deadline: args.deadline || null,
                isDraft: Boolean(args.isDraft),
                expectedBehaviour: args.expectedBehaviour || '',
                actualBehaviour: args.actualBehaviour || '',
                stepsToReproduce: args.stepsToReproduce || '',
                device: args.device || '',
                operatingSystem: args.operatingSystem || '',
                appVersion: args.appVersion || '',
              },
            }
          );

          const ticket = result.body.ticket;
          auditMeta.targetRef = ticket.ticketId;
          return {
            created: true,
            projectId: ticket.projectId,
            ticketId: ticket.ticketId,
            ticket: compactTicket(ticket, { includeFullDescription: true }),
          };
        }
      )
  );

  server.registerTool(
    'get_ticket',
    {
      title: 'Get Ticket',
      description: 'Fetch complete details of a single ticket by ticket code (e.g. TOLII-001) or numeric ID.',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code (e.g. TOLII-001) or numeric ID.'),
        includeComments: z.boolean().optional().default(true).describe('Include comments list.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ ticketId, includeComments = true }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_ticket', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          const result = await runControllerChain([ticketController.getTicketById], {
            method: 'GET',
            user: mcpContext.user,
            params: { id: String(ticketId) },
          });
          return {
            ticket: compactTicket(result.body.ticket, {
              includeFullDescription: true,
              includeComments,
            }),
          };
        }
      )
  );

  server.registerTool(
    'list_tickets',
    {
      title: 'List Tickets',
      description: 'List tickets in a project with optional filters (status, priority, type, assignee, module, deadline, sort, pagination).',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional().describe('Project key or ID.'),
        status: z.enum(TICKET_STATUS_VALUES).optional(),
        priority: z.enum(TICKET_PRIORITY_VALUES).optional(),
        type: z.enum(TICKET_TYPE_VALUES).optional(),
        assignee: z.union([z.string(), z.number()]).optional().describe('Filter by assignee user ID, email, or name.'),
        module: z.string().optional(),
        deadline: z.enum(['overdue', 'today', 'upcoming', 'none']).optional(),
        includeDrafts: z.boolean().optional().default(false),
        sort: z.enum(['newest', 'oldest', 'priority']).optional().default('newest'),
        page: z.number().int().min(1).optional().default(1),
        limit: z.number().int().min(1).max(50).optional().default(20),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      executeMcpTool(
        { mcpContext, toolName: 'list_tickets', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, args.project);
          auditMeta.projectId = proj.id;
          auditMeta.targetRef = proj.projectKey;

          let assigneeQueryId;
          if (args.assignee !== undefined && args.assignee !== '') {
            const ids = await resolveProjectUserIdentifiers(proj.id, [args.assignee]);
            assigneeQueryId = String(ids[0]);
          }

          const result = await runControllerChain(
            [requireProjectAccess({ source: 'context' }), ticketController.getTickets],
            {
              method: 'GET',
              user: mcpContext.user,
              headers: { 'x-project-id': String(proj.id) },
              query: {
                projectId: String(proj.id),
                status: args.status,
                priority: args.priority,
                type: args.type,
                assignee: assigneeQueryId,
                module: args.module,
                deadline: args.deadline,
                includeDrafts: args.includeDrafts ? 'true' : 'false',
                sort: args.sort,
                page: String(args.page),
                limit: String(args.limit),
              },
            }
          );

          return {
            project: { id: proj.id, projectKey: proj.projectKey, name: proj.name },
            total: result.body.total,
            page: result.body.page,
            limit: result.body.limit,
            totalPages: result.body.totalPages,
            tickets: (result.body.tickets || []).map((t) => compactTicket(t)),
          };
        }
      )
  );

  server.registerTool(
    'search_tickets',
    {
      title: 'Search Tickets',
      description: 'Search tickets by keyword across ticket ID, title, description, type, status, module, or assignee.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional().describe('Project key or ID.'),
        query: z.string().min(1).describe('Search query string.'),
        status: z.enum(TICKET_STATUS_VALUES).optional(),
        priority: z.enum(TICKET_PRIORITY_VALUES).optional(),
        type: z.enum(TICKET_TYPE_VALUES).optional(),
        includeDrafts: z.boolean().optional().default(false),
        limit: z.number().int().min(1).max(50).optional().default(15),
        page: z.number().int().min(1).optional().default(1),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      executeMcpTool(
        { mcpContext, toolName: 'search_tickets', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, args.project);
          auditMeta.projectId = proj.id;
          auditMeta.targetRef = args.query.slice(0, 64);

          const result = await runControllerChain(
            [requireProjectAccess({ source: 'context' }), ticketController.getTickets],
            {
              method: 'GET',
              user: mcpContext.user,
              headers: { 'x-project-id': String(proj.id) },
              query: {
                projectId: String(proj.id),
                search: args.query,
                status: args.status,
                priority: args.priority,
                type: args.type,
                includeDrafts: args.includeDrafts ? 'true' : 'false',
                page: String(args.page),
                limit: String(args.limit),
              },
            }
          );

          return {
            project: { id: proj.id, projectKey: proj.projectKey, name: proj.name },
            query: args.query,
            total: result.body.total,
            tickets: (result.body.tickets || []).map((t) => compactTicket(t)),
          };
        }
      )
  );

  server.registerTool(
    'update_ticket',
    {
      title: 'Update Ticket',
      description: 'Update ticket fields (title, description, type, priority, module, deadline, parentId, assignees, status, or bug metadata). Enforces existing role and archived-project rules.',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code (e.g. TOLII-001) or numeric ID.'),
        title: z.string().min(1).max(255).optional(),
        description: z.string().min(1).optional(),
        type: z.enum(TICKET_TYPE_VALUES).optional(),
        priority: z.enum(TICKET_PRIORITY_VALUES).optional(),
        module: z.string().optional(),
        deadline: z.string().nullable().optional().describe('YYYY-MM-DD or null to clear.'),
        parentTicketId: z.union([z.string(), z.number()]).nullable().optional().describe('Parent ticket code/ID, or null to unlink parent.'),
        assignees: z.array(z.union([z.string(), z.number()])).optional().describe('Full replacement list of assignee IDs, emails, or names.'),
        status: z.enum(TICKET_STATUS_VALUES).optional(),
        expectedBehaviour: z.string().optional(),
        actualBehaviour: z.string().optional(),
        stepsToReproduce: z.string().optional(),
        device: z.string().optional(),
        operatingSystem: z.string().optional(),
        appVersion: z.string().optional(),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: false },
    },
    async (args) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'update_ticket',
          scope: 'write',
          actionType: 'write',
          idempotencyKey: args.idempotencyKey,
        },
        async (auditMeta) => {
          const ticketRow = await ensureCredentialAllowsTicketProject(mcpContext, args.ticketId, auditMeta);

          const body = {};
          const copyFields = [
            'title',
            'description',
            'type',
            'priority',
            'module',
            'deadline',
            'status',
            'expectedBehaviour',
            'actualBehaviour',
            'stepsToReproduce',
            'device',
            'operatingSystem',
            'appVersion',
          ];
          for (const field of copyFields) {
            if (args[field] !== undefined) body[field] = args[field];
          }
          if (args.parentTicketId !== undefined) {
            body.parentId = args.parentTicketId;
          }
          if (args.assignees !== undefined) {
            body.assignees = await resolveProjectUserIdentifiers(ticketRow.projectId, args.assignees);
          }

          const result = await runControllerChain(
            [ticketController.requireTicketWriteAccess, ticketController.updateTicket],
            {
              method: 'PUT',
              user: mcpContext.user,
              params: { id: String(args.ticketId) },
              body,
              headers: args.idempotencyKey ? { 'x-idempotency-key': args.idempotencyKey } : {},
            }
          );

          return {
            updated: true,
            projectId: result.body.ticket.projectId,
            ticketId: result.body.ticket.ticketId,
            ticket: compactTicket(result.body.ticket, { includeFullDescription: true }),
          };
        }
      )
  );

  server.registerTool(
    'move_ticket',
    {
      title: 'Move Ticket Status',
      description:
        'Transition ticket workflow status (DRAFT, TODO, IN PROGRESS, DONE, VERIFIED). Strictly enforces assignee and QA Tester role rules.',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code (e.g. TOLII-001) or numeric ID.'),
        status: z.enum(TICKET_STATUS_VALUES).describe('Target status: DRAFT, TODO, IN PROGRESS, DONE, VERIFIED.'),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: false },
    },
    async ({ ticketId, status, idempotencyKey }) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'move_ticket',
          scope: 'write',
          actionType: 'write',
          idempotencyKey,
        },
        async (auditMeta) => {
          await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);

          const result = await runControllerChain(
            [ticketController.requireTicketWriteAccess, ticketController.updateTicketStatus],
            {
              method: 'PATCH',
              user: mcpContext.user,
              params: { id: String(ticketId) },
              body: { status },
              headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {},
            }
          );

          return {
            moved: true,
            projectId: result.body.ticket.projectId,
            ticketId: result.body.ticket.ticketId,
            status: result.body.ticket.status,
            ticket: compactTicket(result.body.ticket),
          };
        }
      )
  );

  server.registerTool(
    'assign_ticket',
    {
      title: 'Assign Ticket',
      description: 'Replace the assignee list on a ticket with one or more authorized project members (user IDs, emails, or names).',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code (e.g. TOLII-001) or numeric ID.'),
        assignees: z.array(z.union([z.string(), z.number()])).describe('Assignee user IDs, emails, or names (pass [] to unassign all).'),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: false },
    },
    async ({ ticketId, assignees, idempotencyKey }) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'assign_ticket',
          scope: 'write',
          actionType: 'write',
          idempotencyKey,
        },
        async (auditMeta) => {
          const ticketRow = await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          const assigneeIds = await resolveProjectUserIdentifiers(ticketRow.projectId, assignees);

          const result = await runControllerChain(
            [ticketController.requireTicketWriteAccess, ticketController.updateTicket],
            {
              method: 'PUT',
              user: mcpContext.user,
              params: { id: String(ticketId) },
              body: { assignees: assigneeIds },
              headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {},
            }
          );

          return {
            assigned: true,
            projectId: result.body.ticket.projectId,
            ticketId: result.body.ticket.ticketId,
            assignees: result.body.ticket.assignees,
            ticket: compactTicket(result.body.ticket),
          };
        }
      )
  );

  server.registerTool(
    'delete_ticket',
    {
      title: 'Delete Ticket',
      description:
        'Permanently delete a ticket (Project Admin or Global Administrator only, requires delete scope and explicit confirm=true).',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code (e.g. TOLII-001) or numeric ID.'),
        confirm: z.boolean().describe('Must be explicitly set to true to confirm irreversible deletion.'),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: true },
    },
    async ({ ticketId, confirm, idempotencyKey }) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'delete_ticket',
          scope: 'delete',
          actionType: 'delete',
          idempotencyKey,
        },
        async (auditMeta) => {
          const row = await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          if (confirm !== true) {
            const err = new Error(
              `Deletion of ${row.ticketId} requires explicit confirmation: pass confirm=true.`
            );
            err.statusCode = 400;
            throw err;
          }

          const result = await runControllerChain(
            [ticketController.requireTicketWriteAccess, ticketController.deleteTicket],
            {
              method: 'DELETE',
              user: mcpContext.user,
              params: { id: String(ticketId) },
            }
          );

          return {
            deleted: true,
            projectId: row.projectId,
            ticketId: row.ticketId,
            message: result.body?.message || `${row.ticketId} deleted.`,
          };
        }
      )
  );

  server.registerTool(
    'get_ticket_history',
    {
      title: 'Get Ticket History',
      description: 'Retrieve the chronological activity history timeline of a ticket.',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code (e.g. TOLII-001) or numeric ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ ticketId }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_ticket_history', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          const result = await runControllerChain([ticketController.getTicketById], {
            method: 'GET',
            user: mcpContext.user,
            params: { id: String(ticketId) },
          });
          const ticket = result.body.ticket;
          return {
            ticketId: ticket.ticketId,
            title: ticket.title,
            status: ticket.status,
            history: ticket.activityHistory || [],
            dashboardUrl: buildTicketDashboardUrl(ticket.ticketId),
          };
        }
      )
  );

  server.registerTool(
    'link_tickets',
    {
      title: 'Link Tickets',
      description: 'Link two tickets within the same project (relates_to, blocks, is_blocked_by, duplicates).',
      inputSchema: {
        sourceTicketId: z.union([z.string(), z.number()]).describe('Source ticket code or numeric ID.'),
        targetTicketId: z.union([z.string(), z.number()]).describe('Target ticket code or numeric ID (must belong to same project).'),
        linkType: z.enum(LINK_TYPE_VALUES).optional().default('relates_to'),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: false },
    },
    async ({ sourceTicketId, targetTicketId, linkType = 'relates_to', idempotencyKey }) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'link_tickets',
          scope: 'write',
          actionType: 'write',
          idempotencyKey,
        },
        async (auditMeta) => {
          await ensureCredentialAllowsTicketProject(mcpContext, sourceTicketId, auditMeta);
          const result = await runControllerChain(
            [ticketController.requireTicketWriteAccess, ticketController.addTicketLink],
            {
              method: 'POST',
              user: mcpContext.user,
              params: { id: String(sourceTicketId) },
              body: { targetTicketId, linkType },
            }
          );
          return {
            linked: true,
            projectId: result.body.ticket.projectId,
            ticketId: result.body.ticket.ticketId,
            links: result.body.ticket.links || [],
          };
        }
      )
  );

  server.registerTool(
    'unlink_tickets',
    {
      title: 'Unlink Tickets',
      description: 'Remove a ticket relationship by linkId (requires confirm=true).',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code or numeric ID.'),
        linkId: z.number().int().positive().describe('Numeric ID of the link to remove.'),
        confirm: z.boolean().describe('Must be explicitly true to confirm unlinking.'),
      },
      annotations: { destructiveHint: true },
    },
    async ({ ticketId, linkId, confirm }) =>
      executeMcpTool(
        { mcpContext, toolName: 'unlink_tickets', scope: 'delete', actionType: 'delete' },
        async (auditMeta) => {
          const row = await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          if (confirm !== true) {
            const err = new Error('Removing a ticket link requires explicit confirm=true.');
            err.statusCode = 400;
            throw err;
          }
          const result = await runControllerChain(
            [ticketController.requireTicketWriteAccess, ticketController.removeTicketLink],
            {
              method: 'DELETE',
              user: mcpContext.user,
              params: { id: String(ticketId), linkId: String(linkId) },
            }
          );
          return {
            unlinked: true,
            projectId: row.projectId,
            ticketId: row.ticketId,
            links: result.body.ticket.links || [],
          };
        }
      )
  );

  // =========================================================================
  // C. STORY AND HIERARCHY TOOLS
  // =========================================================================

  server.registerTool(
    'create_story',
    {
      title: 'Create Story',
      description: 'Create a Story ticket (optionally linked under an Epic via parentEpicId). Respects Epic → Story → Subtask hierarchy.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional(),
        title: z.string().min(1).max(255),
        description: z.string().min(1),
        priority: z.enum(TICKET_PRIORITY_VALUES).optional().default('MEDIUM'),
        module: z.string().optional(),
        assignees: z.array(z.union([z.string(), z.number()])).optional(),
        parentEpicId: z.union([z.string(), z.number()]).optional().describe('Optional parent Epic code or ID.'),
        deadline: z.string().optional(),
        isDraft: z.boolean().optional().default(false),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: false },
    },
    async (args) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'create_story',
          scope: 'write',
          actionType: 'write',
          idempotencyKey: args.idempotencyKey,
        },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, args.project);
          auditMeta.projectId = proj.id;

          const assigneeIds = args.assignees
            ? await resolveProjectUserIdentifiers(proj.id, args.assignees)
            : [];
          const mods = Array.isArray(proj.modules) ? proj.modules : [];
          const defaultModule = args.module || (mods.length > 0 ? mods[0] : 'General');

          const result = await runControllerChain(
            [
              requireProjectAccess({ source: 'context', requireActive: true }),
              requireWritePermission,
              ticketController.createTicket,
            ],
            {
              method: 'POST',
              user: mcpContext.user,
              query: { projectId: String(proj.id) },
              headers: { 'x-project-id': String(proj.id) },
              body: {
                title: args.title,
                description: args.description,
                type: 'Story',
                priority: args.priority,
                module: defaultModule,
                assignees: assigneeIds,
                parentId: args.parentEpicId || null,
                deadline: args.deadline || null,
                isDraft: Boolean(args.isDraft),
              },
            }
          );

          const ticket = result.body.ticket;
          auditMeta.targetRef = ticket.ticketId;
          return {
            created: true,
            projectId: ticket.projectId,
            ticketId: ticket.ticketId,
            story: compactTicket(ticket, { includeFullDescription: true }),
          };
        }
      )
  );

  server.registerTool(
    'update_story',
    {
      title: 'Update Story',
      description: 'Update an existing Story ticket (title, description, priority, module, deadline, assignees, status, or parent Epic).',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Story ticket code or numeric ID.'),
        title: z.string().min(1).max(255).optional(),
        description: z.string().min(1).optional(),
        priority: z.enum(TICKET_PRIORITY_VALUES).optional(),
        module: z.string().optional(),
        deadline: z.string().nullable().optional(),
        parentEpicId: z.union([z.string(), z.number()]).nullable().optional(),
        assignees: z.array(z.union([z.string(), z.number()])).optional(),
        status: z.enum(TICKET_STATUS_VALUES).optional(),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: false },
    },
    async (args) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'update_story',
          scope: 'write',
          actionType: 'write',
          idempotencyKey: args.idempotencyKey,
        },
        async (auditMeta) => {
          const row = await ensureCredentialAllowsTicketProject(mcpContext, args.ticketId, auditMeta);
          if (row.type !== 'Story') {
            const err = new Error(`Ticket ${row.ticketId} is type '${row.type}', not 'Story'. Use update_ticket instead.`);
            err.statusCode = 400;
            throw err;
          }

          const body = {};
          for (const field of ['title', 'description', 'priority', 'module', 'deadline', 'status']) {
            if (args[field] !== undefined) body[field] = args[field];
          }
          if (args.parentEpicId !== undefined) body.parentId = args.parentEpicId;
          if (args.assignees !== undefined) {
            body.assignees = await resolveProjectUserIdentifiers(row.projectId, args.assignees);
          }

          const result = await runControllerChain(
            [ticketController.requireTicketWriteAccess, ticketController.updateTicket],
            {
              method: 'PUT',
              user: mcpContext.user,
              params: { id: String(args.ticketId) },
              body,
              headers: args.idempotencyKey ? { 'x-idempotency-key': args.idempotencyKey } : {},
            }
          );

          return {
            updated: true,
            projectId: result.body.ticket.projectId,
            ticketId: result.body.ticket.ticketId,
            story: compactTicket(result.body.ticket, { includeFullDescription: true }),
          };
        }
      )
  );

  server.registerTool(
    'get_story',
    {
      title: 'Get Story',
      description: 'Fetch details of a Story ticket including parent Epic and child subtasks.',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Story code or numeric ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ ticketId }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_story', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const row = await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          if (row.type !== 'Story') {
            const err = new Error(`Ticket ${row.ticketId} is type '${row.type}', not 'Story'.`);
            err.statusCode = 400;
            throw err;
          }
          const result = await runControllerChain([ticketController.getTicketById], {
            method: 'GET',
            user: mcpContext.user,
            params: { id: String(ticketId) },
          });
          return {
            story: compactTicket(result.body.ticket, {
              includeFullDescription: true,
              includeComments: true,
            }),
          };
        }
      )
  );

  server.registerTool(
    'list_stories',
    {
      title: 'List Stories',
      description: 'List Story tickets in a project.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional(),
        status: z.enum(TICKET_STATUS_VALUES).optional(),
        priority: z.enum(TICKET_PRIORITY_VALUES).optional(),
        page: z.number().int().min(1).optional().default(1),
        limit: z.number().int().min(1).max(50).optional().default(20),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      executeMcpTool(
        { mcpContext, toolName: 'list_stories', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, args.project);
          auditMeta.projectId = proj.id;
          auditMeta.targetRef = proj.projectKey;

          const result = await runControllerChain(
            [requireProjectAccess({ source: 'context' }), ticketController.getTickets],
            {
              method: 'GET',
              user: mcpContext.user,
              headers: { 'x-project-id': String(proj.id) },
              query: {
                projectId: String(proj.id),
                type: 'Story',
                status: args.status,
                priority: args.priority,
                page: String(args.page),
                limit: String(args.limit),
              },
            }
          );

          return {
            project: { id: proj.id, projectKey: proj.projectKey },
            total: result.body.total,
            stories: (result.body.tickets || []).map((t) => compactTicket(t)),
          };
        }
      )
  );

  server.registerTool(
    'create_subtask',
    {
      title: 'Create Subtask',
      description: 'Create a Subtask under a parent Story, Task, Bug, or Epic (enforces same-project and max depth 3).',
      inputSchema: {
        parentTicketId: z.union([z.string(), z.number()]).describe('Parent ticket code (e.g. TOLII-012) or numeric ID.'),
        title: z.string().min(1).max(255),
        description: z.string().min(1),
        priority: z.enum(TICKET_PRIORITY_VALUES).optional().default('MEDIUM'),
        module: z.string().optional(),
        assignees: z.array(z.union([z.string(), z.number()])).optional(),
        deadline: z.string().optional(),
        isDraft: z.boolean().optional().default(false),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: false },
    },
    async (args) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'create_subtask',
          scope: 'write',
          actionType: 'write',
          idempotencyKey: args.idempotencyKey,
        },
        async (auditMeta) => {
          const parentRow = await ensureCredentialAllowsTicketProject(
            mcpContext,
            args.parentTicketId,
            auditMeta
          );
          const proj = await Project.findByPk(parentRow.projectId);
          const assigneeIds = args.assignees
            ? await resolveProjectUserIdentifiers(parentRow.projectId, args.assignees)
            : [];
          const mods = Array.isArray(proj?.modules) ? proj.modules : [];
          const defaultModule = args.module || (mods.length > 0 ? mods[0] : 'General');

          const result = await runControllerChain(
            [
              requireProjectAccess({ source: 'context', requireActive: true }),
              requireWritePermission,
              ticketController.createTicket,
            ],
            {
              method: 'POST',
              user: mcpContext.user,
              query: { projectId: String(parentRow.projectId) },
              headers: { 'x-project-id': String(parentRow.projectId) },
              body: {
                title: args.title,
                description: args.description,
                type: 'Subtask',
                priority: args.priority,
                module: defaultModule,
                assignees: assigneeIds,
                parentId: parentRow.ticketId,
                deadline: args.deadline || null,
                isDraft: Boolean(args.isDraft),
              },
            }
          );

          const ticket = result.body.ticket;
          auditMeta.targetRef = ticket.ticketId;
          return {
            created: true,
            projectId: ticket.projectId,
            ticketId: ticket.ticketId,
            subtask: compactTicket(ticket, { includeFullDescription: true }),
          };
        }
      )
  );

  server.registerTool(
    'get_ticket_hierarchy',
    {
      title: 'Get Ticket Hierarchy',
      description: 'Inspect the Epic → Story/Task → Subtask hierarchy tree centered on a ticket.',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code or numeric ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ ticketId }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_ticket_hierarchy', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const row = await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          await authorizeProjectForRecord(
            { user: mcpContext.user, headers: {}, query: {}, params: {} },
            row.projectId
          );

          const loadNode = async (id, depth = 0, visited = new Set()) => {
            if (!id || visited.has(id) || depth > 4) return null;
            visited.add(id);
            const t = await Ticket.findByPk(id, {
              attributes: ['id', 'ticketId', 'projectId', 'title', 'type', 'status', 'priority', 'parentId'],
              include: [
                {
                  model: TicketAssignee,
                  as: 'assigneeLinks',
                  include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
                },
              ],
            });
            if (!t || Number(t.projectId) !== Number(row.projectId)) return null;
            const childrenRows = await Ticket.findAll({
              where: { parentId: t.id, projectId: row.projectId },
              attributes: ['id'],
              order: [['sequenceNumber', 'ASC']],
            });
            const children = [];
            for (const c of childrenRows) {
              const childNode = await loadNode(c.id, depth + 1, new Set(visited));
              if (childNode) children.push(childNode);
            }
            return {
              id: t.id,
              ticketId: t.ticketId,
              title: t.title,
              type: t.type,
              status: t.status,
              priority: t.priority,
              assignees: (t.assigneeLinks || [])
                .map((l) => l.user)
                .filter(Boolean)
                .map((u) => ({ id: u.id, name: u.name })),
              children,
            };
          };

          // Walk up to root parent safely (cycle guard)
          let current = await Ticket.findByPk(row.id, { attributes: ['id', 'parentId', 'projectId'] });
          const seenUp = new Set([current.id]);
          while (current?.parentId && !seenUp.has(current.parentId)) {
            seenUp.add(current.parentId);
            const nextParent = await Ticket.findByPk(current.parentId, {
              attributes: ['id', 'parentId', 'projectId'],
            });
            if (!nextParent || Number(nextParent.projectId) !== Number(row.projectId)) break;
            current = nextParent;
          }

          const tree = await loadNode(current.id);
          return {
            requestedTicketId: row.ticketId,
            rootTicketId: tree?.ticketId || row.ticketId,
            hierarchy: tree,
          };
        }
      )
  );

  // =========================================================================
  // D. COMMENT TOOLS
  // =========================================================================

  server.registerTool(
    'add_comment',
    {
      title: 'Add Comment',
      description: 'Add a comment to a ticket. Preserves @mention notifications, Activity log, and WhatsApp group updates.',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code (e.g. TOLII-001) or numeric ID.'),
        text: z.string().min(1).describe('Comment text (supports @Name mentions).'),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: false },
    },
    async ({ ticketId, text, idempotencyKey }) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'add_comment',
          scope: 'write',
          actionType: 'write',
          idempotencyKey,
        },
        async (auditMeta) => {
          await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          const result = await runControllerChain(
            [ticketController.requireTicketWriteAccess, ticketController.addComment],
            {
              method: 'POST',
              user: mcpContext.user,
              params: { id: String(ticketId) },
              body: { text },
            }
          );

          const ticket = result.body.ticket;
          const comments = ticket.comments || [];
          const latestComment = comments[comments.length - 1] || null;
          return {
            commented: true,
            projectId: ticket.projectId,
            ticketId: ticket.ticketId,
            replyCount: ticket.replyCount,
            latestComment,
            dashboardUrl: buildTicketDashboardUrl(ticket.ticketId),
          };
        }
      )
  );

  server.registerTool(
    'get_comments',
    {
      title: 'Get Comments',
      description: 'List all comments on a ticket.',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code (e.g. TOLII-001) or numeric ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ ticketId }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_comments', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          const result = await runControllerChain([ticketController.getTicketById], {
            method: 'GET',
            user: mcpContext.user,
            params: { id: String(ticketId) },
          });
          const ticket = result.body.ticket;
          return {
            ticketId: ticket.ticketId,
            total: (ticket.comments || []).length,
            comments: ticket.comments || [],
          };
        }
      )
  );

  // =========================================================================
  // E. TEAM TOOLS
  // =========================================================================

  server.registerTool(
    'list_team_members',
    {
      title: 'List Team Members',
      description: 'List active team members for a project (or active workspace members when project is omitted and single project does not apply).',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional().describe('Optional project key or ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project }) =>
      executeMcpTool(
        { mcpContext, toolName: 'list_team_members', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          if (project !== undefined && project !== '') {
            const proj = await resolveProjectForMcp(mcpContext, project);
            auditMeta.projectId = proj.id;
            auditMeta.targetRef = proj.projectKey;
            const res = await runControllerChain(
              [requireProjectAccess({ source: 'param' }), projectController.listProjectMembers],
              { method: 'GET', user: mcpContext.user, params: { projectId: String(proj.id) } }
            );
            return {
              scope: 'project',
              project: { id: proj.id, projectKey: proj.projectKey },
              members: res.body?.members || [],
            };
          }

          if (mcpContext.allowedProjectIds && mcpContext.allowedProjectIds.length > 0) {
            const firstProj = await Project.findByPk(mcpContext.allowedProjectIds[0]);
            if (firstProj) {
              auditMeta.projectId = firstProj.id;
              const res = await runControllerChain(
                [requireProjectAccess({ source: 'param' }), projectController.listProjectMembers],
                { method: 'GET', user: mcpContext.user, params: { projectId: String(firstProj.id) } }
              );
              return {
                scope: 'project',
                project: { id: firstProj.id, projectKey: firstProj.projectKey },
                members: res.body?.members || [],
              };
            }
          }

          const res = await runControllerChain([userController.getUsers], {
            method: 'GET',
            user: mcpContext.user,
          });
          return {
            scope: 'workspace',
            members: (res.body?.users || []).map((u) => ({
              id: u.id,
              name: u.name,
              email: u.email,
              role: u.role,
              additionalRole: u.additionalRole || null,
            })),
          };
        }
      )
  );

  server.registerTool(
    'get_member_workload',
    {
      title: 'Get Member Workload',
      description: 'View per-member ticket workload breakdown in a project.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_member_workload', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, project);
          auditMeta.projectId = proj.id;
          auditMeta.targetRef = proj.projectKey;

          const result = await runControllerChain(
            [requireProjectAccess({ source: 'context' }), userController.getTeamOverview],
            {
              method: 'GET',
              user: mcpContext.user,
              headers: { 'x-project-id': String(proj.id) },
              query: { projectId: String(proj.id) },
            }
          );

          return {
            project: result.body.project,
            totalTickets: result.body.totalTickets,
            summary: result.body.summary,
            members: result.body.members,
          };
        }
      )
  );

  server.registerTool(
    'get_my_tasks',
    {
      title: 'Get My Tasks',
      description: 'List tickets assigned to the authenticated user (optionally filtered to a project).',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional(),
        includeCompleted: z.boolean().optional().default(false),
        limit: z.number().int().min(1).max(50).optional().default(20),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project, includeCompleted = false, limit = 20 }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_my_tasks', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          let allowedIds;
          if (project !== undefined && project !== '') {
            const proj = await resolveProjectForMcp(mcpContext, project);
            auditMeta.projectId = proj.id;
            auditMeta.targetRef = proj.projectKey;
            await runControllerChain([requireProjectAccess({ source: 'context' })], {
              method: 'GET',
              user: mcpContext.user,
              headers: { 'x-project-id': String(proj.id) },
              query: { projectId: String(proj.id) },
            });
            allowedIds = [proj.id];
          } else if (isGlobalAdmin(mcpContext.user)) {
            const allProjects = await Project.findAll({ attributes: ['id'] });
            allowedIds = allProjects
              .map((p) => p.id)
              .filter((id) => isProjectAllowedByCredential(mcpContext, id));
          } else {
            const userIds = await getAuthorizedProjectIdsForUser(mcpContext.user);
            allowedIds = userIds.filter((id) => isProjectAllowedByCredential(mcpContext, id));
          }

          if (allowedIds.length === 0) {
            return { user: mcpContext.user.name, total: 0, tasks: [] };
          }

          const assigneeLinks = await TicketAssignee.findAll({
            where: { userId: mcpContext.user.id },
            attributes: ['ticketId'],
          });
          const assignedTicketIds = assigneeLinks.map((a) => a.ticketId);
          if (assignedTicketIds.length === 0) {
            return { user: mcpContext.user.name, total: 0, tasks: [] };
          }

          const statusFilter = includeCompleted
            ? { [Op.ne]: 'DRAFT' }
            : { [Op.notIn]: ['DRAFT', 'VERIFIED'] };

          const tickets = await Ticket.findAll({
            where: {
              id: assignedTicketIds,
              projectId: allowedIds,
              status: statusFilter,
            },
            order: [['updatedAt', 'DESC']],
            limit,
          });

          return {
            user: { id: mcpContext.user.id, name: mcpContext.user.name, email: mcpContext.user.email },
            total: tickets.length,
            tasks: tickets.map((t) => ({
              id: t.id,
              ticketId: t.ticketId,
              projectId: t.projectId,
              title: t.title,
              type: t.type,
              status: t.status,
              priority: t.priority,
              module: t.module,
              deadline: t.deadline,
              dashboardUrl: buildTicketDashboardUrl(t.ticketId),
            })),
          };
        }
      )
  );

  server.registerTool(
    'assign_ticket_to_member',
    {
      title: 'Assign Ticket to Member',
      description: 'Assign a ticket to one specific project member (either adding to existing assignees or replacing).',
      inputSchema: {
        ticketId: z.union([z.string(), z.number()]).describe('Ticket code or numeric ID.'),
        member: z.union([z.string(), z.number()]).describe('Target member user ID, email, or name (e.g. "Kuldip").'),
        mode: z.enum(['add', 'replace']).optional().default('replace').describe('Replace all assignees or add alongside existing ones.'),
        idempotencyKey: z.string().max(128).optional(),
      },
      annotations: { destructiveHint: false },
    },
    async ({ ticketId, member, mode = 'replace', idempotencyKey }) =>
      executeMcpTool(
        {
          mcpContext,
          toolName: 'assign_ticket_to_member',
          scope: 'write',
          actionType: 'write',
          idempotencyKey,
        },
        async (auditMeta) => {
          const row = await ensureCredentialAllowsTicketProject(mcpContext, ticketId, auditMeta);
          const [targetUserId] = await resolveProjectUserIdentifiers(row.projectId, [member]);

          let nextAssigneeIds = [targetUserId];
          if (mode === 'add') {
            const currentLinks = await TicketAssignee.findAll({
              where: { ticketId: row.id },
              order: [['position', 'ASC']],
            });
            nextAssigneeIds = Array.from(
              new Set([...currentLinks.map((l) => Number(l.userId)), Number(targetUserId)])
            );
          }

          const result = await runControllerChain(
            [ticketController.requireTicketWriteAccess, ticketController.updateTicket],
            {
              method: 'PUT',
              user: mcpContext.user,
              params: { id: String(ticketId) },
              body: { assignees: nextAssigneeIds },
              headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {},
            }
          );

          return {
            assigned: true,
            projectId: result.body.ticket.projectId,
            ticketId: result.body.ticket.ticketId,
            assignees: result.body.ticket.assignees,
            ticket: compactTicket(result.body.ticket),
          };
        }
      )
  );

  // =========================================================================
  // F. DASHBOARD TOOLS
  // =========================================================================

  server.registerTool(
    'get_dashboard_stats',
    {
      title: 'Get Dashboard Stats',
      description: 'Get live KPI counts, status distribution, project progress, upcoming deadlines, and latest release for a project.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_dashboard_stats', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, project);
          auditMeta.projectId = proj.id;
          auditMeta.targetRef = proj.projectKey;

          const result = await runControllerChain(
            [requireProjectAccess({ source: 'context' }), dashboardController.getDashboardData],
            {
              method: 'GET',
              user: mcpContext.user,
              headers: { 'x-project-id': String(proj.id) },
              query: { projectId: String(proj.id) },
            }
          );

          return {
            project: result.body.project,
            kpis: result.body.kpis,
            distribution: result.body.distribution,
            projectProgress: result.body.projectProgress,
            upcomingDeadlines: result.body.upcomingDeadlines,
            latestRelease: result.body.latestRelease,
          };
        }
      )
  );

  server.registerTool(
    'get_project_activity',
    {
      title: 'Get Project Activity',
      description: 'Get recent activity feed and recently updated tickets for a project.',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_project_activity', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const proj = await resolveProjectForMcp(mcpContext, project);
          auditMeta.projectId = proj.id;
          auditMeta.targetRef = proj.projectKey;

          const result = await runControllerChain(
            [requireProjectAccess({ source: 'context' }), dashboardController.getDashboardData],
            {
              method: 'GET',
              user: mcpContext.user,
              headers: { 'x-project-id': String(proj.id) },
              query: { projectId: String(proj.id) },
            }
          );

          return {
            project: result.body.project,
            recentActivities: result.body.recentActivities || [],
            recentTickets: result.body.recentTickets || [],
          };
        }
      )
  );

  server.registerTool(
    'get_my_notifications',
    {
      title: 'Get My Notifications',
      description: 'Fetch recent notifications for the authenticated user (optionally filtered to a project).',
      inputSchema: {
        project: z.union([z.string(), z.number()]).optional(),
        unreadOnly: z.boolean().optional().default(false),
        limit: z.number().int().min(1).max(50).optional().default(20),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ project, unreadOnly = false, limit = 20 }) =>
      executeMcpTool(
        { mcpContext, toolName: 'get_my_notifications', scope: 'read', actionType: 'read' },
        async (auditMeta) => {
          const headers = {};
          const query = {};
          if (project !== undefined && project !== '') {
            const proj = await resolveProjectForMcp(mcpContext, project);
            auditMeta.projectId = proj.id;
            auditMeta.targetRef = proj.projectKey;
            headers['x-project-id'] = String(proj.id);
            query.projectId = String(proj.id);
          }

          const result = await runControllerChain([userController.getNotifications], {
            method: 'GET',
            user: mcpContext.user,
            headers,
            query,
          });

          let list = (result.body?.notifications || []).filter(
            (n) => !n.projectId || isProjectAllowedByCredential(mcpContext, n.projectId)
          );
          if (unreadOnly) {
            list = list.filter((n) => !n.read);
          }

          return {
            unreadCount: result.body?.unreadCount || 0,
            notifications: list.slice(0, limit),
          };
        }
      )
  );

  return server;
}

module.exports = { createToliiMcpServer };
