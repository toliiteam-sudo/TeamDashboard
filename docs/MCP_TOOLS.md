# TOLII Custom MCP Server — Tool Reference

All 30 MCP tools use Zod input validation, enforce the acting user's project roles (`projectContext.js` + `rolePermissions.js`), respect Archived project locks (`409`), and preserve `TicketCounter`, `TicketActivityHistory`, `Activity`, `Notification`, and WhatsApp automation.

> **Unsupported Operations Note:** Consistent with the existing TOLII dashboard backend, **editing existing comments (`update_comment`) is intentionally omitted** because the application supports creating and reading comments only.

---

## A. Project Tools

| Tool | Scope | Purpose | Key Parameters |
| --- | --- | --- | --- |
| `list_projects` | `read` | List projects accessible to both user & MCP token | `includeArchived` |
| `get_project` | `read` | Fetch single project metadata | `project` (key like `TOLII` or ID) |
| `get_project_members` | `read` | List project members & roles | `project` |
| `get_project_details` | `read` | Project metadata + members + KPIs + latest release | `project` |

---

## B. Ticket Tools

| Tool | Scope | Purpose | Key Parameters |
| --- | --- | --- | --- |
| `create_ticket` | `write` | Create Bug, Feature, Suggestion, Task, QA, Epic, Story, or Subtask | `project`, `title`, `description`, `type`, `priority`, `module`, `assignees`, `parentTicketId`, `deadline`, `isDraft`, `idempotencyKey` |
| `get_ticket` | `read` | Get full ticket details, links, subtasks, optional comments | `ticketId` (`TOLII-001` or numeric ID), `includeComments` |
| `list_tickets` | `read` | Filter & paginate project tickets | `project`, `status`, `priority`, `type`, `assignee`, `module`, `deadline`, `includeDrafts`, `sort`, `page`, `limit` |
| `search_tickets` | `read` | Keyword search across ID, title, description, assignee | `project`, `query`, `status`, `priority`, `type`, `limit`, `page` |
| `update_ticket` | `write` | Update title, description, priority, module, deadline, parent, assignees, or status | `ticketId`, fields to update, `idempotencyKey` |
| `move_ticket` | `write` | Transition status (`DRAFT`, `TODO`, `IN PROGRESS`, `DONE`, `VERIFIED`) | `ticketId`, `status`, `idempotencyKey` |
| `assign_ticket` | `write` | Replace full assignee list by ID, email, or name | `ticketId`, `assignees`, `idempotencyKey` |
| `delete_ticket` | `delete` | Permanently delete ticket (Admin only, requires `confirm: true`) | `ticketId`, `confirm`, `idempotencyKey` |
| `get_ticket_history` | `read` | Read chronological ticket activity timeline | `ticketId` |
| `link_tickets` | `write` | Create same-project relationship (`relates_to`, `blocks`, `is_blocked_by`, `duplicates`) | `sourceTicketId`, `targetTicketId`, `linkType`, `idempotencyKey` |
| `unlink_tickets` | `delete` | Remove relationship by link ID (requires `confirm: true`) | `ticketId`, `linkId`, `confirm` |

### Status Transition Rules (Strictly Preserved)

- Allowed statuses: `DRAFT`, `TODO`, `IN PROGRESS`, `DONE`, `VERIFIED`
- **Assigned Developer / Member:** Can move their assigned ticket `TODO -> IN PROGRESS -> DONE` (or return `IN PROGRESS -> TODO`, `DONE -> IN PROGRESS`). Unassigned non-admin/non-assignee transitions are rejected (`403`).
- **QA / Tester:** Can move `DONE -> VERIFIED` and authorized QA returns (`DONE -> TODO`, `DONE -> IN PROGRESS`, `VERIFIED -> IN PROGRESS`).
- **Viewer:** Read-only (`403` on any mutation).
- **Archived Project:** All mutations rejected (`409 Conflict`).

---

## C. Story & Hierarchy Tools

Hierarchy enforced: **Epic → Story / Task / Bug / QA → Subtask** (max 3 levels, same project, cycle-safe).

| Tool | Scope | Purpose | Key Parameters |
| --- | --- | --- | --- |
| `create_story` | `write` | Create a Story (optionally under an Epic) | `project`, `title`, `description`, `priority`, `module`, `assignees`, `parentEpicId`, `deadline`, `isDraft`, `idempotencyKey` |
| `update_story` | `write` | Update an existing Story | `ticketId`, `title`, `description`, `priority`, `module`, `deadline`, `parentEpicId`, `assignees`, `status`, `idempotencyKey` |
| `get_story` | `read` | Fetch Story with parent Epic, child subtasks, and comments | `ticketId` |
| `list_stories` | `read` | List Stories in a project | `project`, `status`, `priority`, `page`, `limit` |
| `create_subtask` | `write` | Create a Subtask under a parent Story/Task/Bug/Epic | `parentTicketId`, `title`, `description`, `priority`, `module`, `assignees`, `deadline`, `isDraft`, `idempotencyKey` |
| `get_ticket_hierarchy` | `read` | Walk up to root Epic and return complete subtree | `ticketId` |

---

## D. Comment Tools

| Tool | Scope | Purpose | Key Parameters |
| --- | --- | --- | --- |
| `add_comment` | `write` | Add comment (supports `@Name` mentions, notifications, WhatsApp) | `ticketId`, `text`, `idempotencyKey` |
| `get_comments` | `read` | List all comments on a ticket | `ticketId` |

---

## E. Team Tools

| Tool | Scope | Purpose | Key Parameters |
| --- | --- | --- | --- |
| `list_team_members` | `read` | List active project members (or workspace users if project omitted) | `project` |
| `get_member_workload` | `read` | Per-member ticket distribution & workload stats | `project` |
| `get_my_tasks` | `read` | Open tickets assigned to the authenticated credential's user | `project`, `includeCompleted`, `limit` |
| `assign_ticket_to_member` | `write` | Assign or add one member (`mode: 'add' \| 'replace'`) | `ticketId`, `member`, `mode`, `idempotencyKey` |

---

## F. Dashboard Tools

| Tool | Scope | Purpose | Key Parameters |
| --- | --- | --- | --- |
| `get_dashboard_stats` | `read` | KPI totals, status distribution, progress, deadlines, latest release | `project` |
| `get_project_activity` | `read` | Recent project activity stream and recent tickets | `project` |
| `get_my_notifications` | `read` | Recent notifications for the authenticated user | `project`, `unreadOnly`, `limit` |
