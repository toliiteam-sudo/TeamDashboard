import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { PriorityBadge, StatusBadge } from '../components/ui/Badge';
import './HelpPage.css';

export function HelpPage() {
  const navigate = useNavigate();

  return (
    <AppShell breadcrumb="Help">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Workspace Help & Guide</h1>
          <p className="tolii-page-subtitle">
            Quick reference for TOLII ticket types, hierarchy, QA workflow, notifications, and calendar.
          </p>
        </div>
        <div className="tolii-page-actions">
          <Button variant="secondary" size="md" onClick={() => navigate('/')}>
            Back to Dashboard
          </Button>
        </div>
      </div>

      <div className="tolii-help-grid">
        {/* Issue Types */}
        <Card className="tolii-help-card">
          <h2 className="tolii-help-card__title">Issue Types</h2>
          <p className="tolii-help-card__desc">
            Choose the issue type that best matches the work item:
          </p>
          <ul className="tolii-help-list">
            <li><strong>Epic</strong> — Large initiative or milestone that groups related Stories and Tasks.</li>
            <li><strong>Story</strong> — User-facing feature or requirement, typically nested under an Epic.</li>
            <li><strong>Task</strong> — Standard development or operational work item.</li>
            <li><strong>Subtask</strong> — Smallest breakdown item nested under a Story, Task, or parent ticket.</li>
            <li><strong>Bug</strong> — Defect or unexpected behaviour; can be standalone, linked, or nested.</li>
            <li><strong>Feature</strong>, <strong>Suggestion</strong>, <strong>QA</strong> — Legacy issue types preserved for existing tickets and QA items.</li>
          </ul>
        </Card>

        {/* Ticket Hierarchy */}
        <Card className="tolii-help-card">
          <h2 className="tolii-help-card__title">Ticket Hierarchy & Parent / Child</h2>
          <p className="tolii-help-card__desc">
            TOLII supports up to <strong>3 hierarchy levels</strong>:
          </p>
          <div className="tolii-help-callout">
            Epic → Story / Task → Subtask
          </div>
          <ul className="tolii-help-list">
            <li>Create child tickets from any eligible parent ticket using <strong>+ Add child ticket</strong>, or select a Parent ticket when creating/editing.</li>
            <li>Parent tickets automatically calculate completion progress from their child tickets (<strong>DONE</strong> + <strong>VERIFIED</strong>).</li>
            <li>Completing all child tickets does <strong>not</strong> automatically mark the parent as <strong>VERIFIED</strong> — QA verification remains manual.</li>
            <li>Deleting a parent ticket keeps its child tickets intact as standalone tickets.</li>
          </ul>
        </Card>

        {/* Ticket Statuses */}
        <Card className="tolii-help-card">
          <h2 className="tolii-help-card__title">Ticket Statuses</h2>
          <p className="tolii-help-card__desc">
            Tickets move through four main workflow stages (plus <strong>DRAFT</strong> for saved drafts):
          </p>
          <div className="tolii-help-badges-list">
            <div className="tolii-help-badge-row">
              <StatusBadge status="TODO" />
              <span>Waiting for development to begin.</span>
            </div>
            <div className="tolii-help-badge-row">
              <StatusBadge status="IN PROGRESS" />
              <span>Actively being worked on by assigned members.</span>
            </div>
            <div className="tolii-help-badge-row">
              <StatusBadge status="DONE" />
              <span>Development completed and ready for QA testing.</span>
            </div>
            <div className="tolii-help-badge-row">
              <StatusBadge status="VERIFIED" />
              <span>Tested and approved by an authorized Tester.</span>
            </div>
          </div>
        </Card>

        {/* Priorities */}
        <Card className="tolii-help-card">
          <h2 className="tolii-help-card__title">Priority Levels</h2>
          <p className="tolii-help-card__desc">
            Priorities indicate urgency across the board, lists, and workload views:
          </p>
          <div className="tolii-help-badges-list">
            <div className="tolii-help-badge-row">
              <PriorityBadge priority="CRITICAL" />
              <span>Blocking or severe issue requiring immediate attention.</span>
            </div>
            <div className="tolii-help-badge-row">
              <PriorityBadge priority="HIGH" />
              <span>Important work scheduled for near-term completion.</span>
            </div>
            <div className="tolii-help-badge-row">
              <PriorityBadge priority="MEDIUM" />
              <span>Normal priority planned in regular workflow.</span>
            </div>
            <div className="tolii-help-badge-row">
              <PriorityBadge priority="LOW" />
              <span>Minor improvement or non-urgent task.</span>
            </div>
          </div>
        </Card>

        {/* Ticket Relationships */}
        <Card className="tolii-help-card">
          <h2 className="tolii-help-card__title">Ticket Relationships</h2>
          <p className="tolii-help-card__desc">
            Link related tickets (including independent Bugs) from the <strong>Linked tickets</strong> section on any ticket detail page:
          </p>
          <ul className="tolii-help-list">
            <li><strong>Relates to</strong> — General connection between two tickets.</li>
            <li><strong>Blocks</strong> — This ticket must be resolved before the target ticket can proceed.</li>
            <li><strong>Is blocked by</strong> — Automatically shown on the target ticket when another ticket blocks it.</li>
            <li><strong>Duplicates</strong> — Marks a ticket that tracks the same issue as another ticket.</li>
          </ul>
        </Card>

        {/* Assignments & Permissions */}
        <Card className="tolii-help-card">
          <h2 className="tolii-help-card__title">Assignments, Roles & QA Workflow</h2>
          <ul className="tolii-help-list">
            <li><strong>Roles</strong>: Workspace members hold <strong>Administrator</strong>, <strong>Developer</strong>, or <strong>Tester</strong> (and may also have an additional role).</li>
            <li><strong>Start / Stop / Complete</strong>: Only <strong>assigned team members</strong> can move a ticket to <strong>IN PROGRESS</strong>, back to <strong>TODO</strong>, or submit it as <strong>DONE</strong>. Being an Administrator does not bypass assignee restrictions.</li>
            <li><strong>QA Verification</strong>: Only authorized <strong>Testers</strong> can verify a <strong>DONE</strong> ticket to <strong>VERIFIED</strong>. If QA fails, a Tester returns the ticket to <strong>IN PROGRESS</strong>.</li>
            <li><strong>Due Dates</strong>: Assigned members, the ticket reporter, or an Administrator can set or update a ticket&apos;s due date.</li>
          </ul>
        </Card>

        {/* Notifications */}
        <Card className="tolii-help-card">
          <h2 className="tolii-help-card__title">Notifications</h2>
          <p className="tolii-help-card__desc">
            All active team members—including the person performing the action—receive one notification per event for ticket creation, assignments, status changes, comments, <code>@mentions</code>, due-date updates, deletions, and APK releases.
          </p>
          <ul className="tolii-help-list">
            <li><strong>All</strong> — Every notification received.</li>
            <li><strong>Unread</strong> / <strong>Read</strong> — Filter by read status or mark items as read.</li>
            <li><strong>Mentions</strong> — Shows only comments where you were directly <code>@mentioned</code>.</li>
            <li><strong>My Activity</strong> — Shows notifications for actions you performed.</li>
          </ul>
        </Card>

        {/* Board & Calendar Views */}
        <Card className="tolii-help-card">
          <h2 className="tolii-help-card__title">Kanban Board & Calendar Views</h2>
          <ul className="tolii-help-list">
            <li><strong>Board</strong> (default): 4 workflow columns (<strong>TODO</strong>, <strong>IN PROGRESS</strong>, <strong>DONE</strong>, <strong>VERIFIED</strong>) with drag-and-drop and filters.</li>
            <li><strong>Calendar</strong>: Switch to Calendar in the Kanban header to view tickets by their due date in <strong>Week</strong> or <strong>Month</strong> view, jump to <strong>Today</strong>, or filter by <strong>All team tasks</strong>, <strong>My tasks</strong>, <strong>Issue type</strong>, and <strong>Status</strong>.</li>
            <li><strong>Overdue</strong>: Unverified tickets past their due date are highlighted in red.</li>
            <li><strong>Unscheduled</strong>: Tickets without a due date appear in the Unscheduled section instead of using artificial dates.</li>
          </ul>
        </Card>
      </div>
    </AppShell>
  );
}
