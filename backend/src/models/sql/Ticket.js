const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'Ticket',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      ticketId: {
        type: DataTypes.STRING(32),
        allowNull: false,
        unique: true,
        field: 'ticket_id',
      },
      sequenceNumber: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'sequence_number',
      },
      projectId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'project_id',
      },
      title: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      type: {
        type: DataTypes.ENUM(
          'Bug',
          'Feature',
          'Suggestion',
          'Task',
          'QA',
          'Epic',
          'Story',
          'Subtask'
        ),
        allowNull: false,
        defaultValue: 'Bug',
      },
      parentId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'parent_id',
      },
      priority: {
        type: DataTypes.ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'),
        allowNull: false,
        defaultValue: 'HIGH',
      },
      status: {
        type: DataTypes.ENUM('TODO', 'IN PROGRESS', 'DONE', 'VERIFIED', 'DRAFT'),
        allowNull: false,
        defaultValue: 'TODO',
      },
      module: {
        type: DataTypes.STRING(100),
        allowNull: false,
        defaultValue: 'Booking',
      },
      workflowTag: {
        type: DataTypes.STRING(100),
        allowNull: false,
        defaultValue: '',
        field: 'workflow_tag',
      },
      reporterId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'reporter_id',
      },
      deadline: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      expectedBehaviour: {
        type: DataTypes.TEXT,
        allowNull: false,
        defaultValue: '',
        field: 'expected_behaviour',
      },
      actualBehaviour: {
        type: DataTypes.TEXT,
        allowNull: false,
        defaultValue: '',
        field: 'actual_behaviour',
      },
      stepsToReproduce: {
        type: DataTypes.TEXT,
        allowNull: false,
        defaultValue: '',
        field: 'steps_to_reproduce',
      },
      device: {
        type: DataTypes.STRING(120),
        allowNull: false,
        defaultValue: '',
      },
      operatingSystem: {
        type: DataTypes.STRING(120),
        allowNull: false,
        defaultValue: '',
        field: 'operating_system',
      },
      appVersion: {
        type: DataTypes.STRING(120),
        allowNull: false,
        defaultValue: '',
        field: 'app_version',
      },
      replyCount: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        field: 'reply_count',
      },
      isDraft: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_draft',
      },
    },
    {
      tableName: 'tickets',
      timestamps: true,
      underscored: true,
    }
  );
