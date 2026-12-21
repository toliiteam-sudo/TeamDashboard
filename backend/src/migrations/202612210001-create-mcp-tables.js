module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'mcp_credentials',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        name: {
          type: Sequelize.STRING(120),
          allowNull: false,
        },
        client_type: {
          type: Sequelize.STRING(48),
          allowNull: false,
          defaultValue: 'other',
        },
        token_prefix: {
          type: Sequelize.STRING(24),
          allowNull: false,
        },
        token_hash: {
          type: Sequelize.STRING(64),
          allowNull: false,
          unique: true,
        },
        user_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        scopes_json: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        allowed_project_ids_json: {
          type: Sequelize.TEXT,
          allowNull: true,
        },
        expires_at: {
          type: Sequelize.DATE(3),
          allowNull: true,
        },
        revoked_at: {
          type: Sequelize.DATE(3),
          allowNull: true,
        },
        last_used_at: {
          type: Sequelize.DATE(3),
          allowNull: true,
        },
        last_used_ip: {
          type: Sequelize.STRING(64),
          allowNull: false,
          defaultValue: '',
        },
        created_by_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        created_at: {
          type: Sequelize.DATE(3),
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)'),
        },
        updated_at: {
          type: Sequelize.DATE(3),
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)'),
        },
      },
      {
        charset: 'utf8mb4',
        collate: 'utf8mb4_unicode_ci',
      }
    );

    await queryInterface.addIndex('mcp_credentials', ['user_id', 'revoked_at'], {
      name: 'idx_mcp_creds_user_revoked',
    });

    await queryInterface.createTable(
      'mcp_audit_logs',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        credential_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: true,
          references: { model: 'mcp_credentials', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        user_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        project_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: true,
          references: { model: 'projects', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        tool_name: {
          type: Sequelize.STRING(64),
          allowNull: false,
        },
        action_type: {
          type: Sequelize.ENUM('read', 'write', 'delete', 'auth'),
          allowNull: false,
          defaultValue: 'read',
        },
        target_ref: {
          type: Sequelize.STRING(64),
          allowNull: false,
          defaultValue: '',
        },
        status: {
          type: Sequelize.ENUM('success', 'denied', 'error'),
          allowNull: false,
          defaultValue: 'success',
        },
        error_message: {
          type: Sequelize.TEXT,
          allowNull: true,
        },
        duration_ms: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
        },
        created_at: {
          type: Sequelize.DATE(3),
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)'),
        },
      },
      {
        charset: 'utf8mb4',
        collate: 'utf8mb4_unicode_ci',
      }
    );

    await queryInterface.addIndex('mcp_audit_logs', ['credential_id', 'created_at'], {
      name: 'idx_mcp_audit_cred_created',
    });
    await queryInterface.addIndex('mcp_audit_logs', ['project_id', 'created_at'], {
      name: 'idx_mcp_audit_proj_created',
    });

    await queryInterface.createTable(
      'mcp_idempotency_keys',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        credential_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'mcp_credentials', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        tool_name: {
          type: Sequelize.STRING(64),
          allowNull: false,
        },
        idempotency_key: {
          type: Sequelize.STRING(128),
          allowNull: false,
        },
        response_json: {
          type: Sequelize.TEXT('long'),
          allowNull: false,
        },
        created_at: {
          type: Sequelize.DATE(3),
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)'),
        },
      },
      {
        charset: 'utf8mb4',
        collate: 'utf8mb4_unicode_ci',
      }
    );

    await queryInterface.addIndex(
      'mcp_idempotency_keys',
      ['credential_id', 'tool_name', 'idempotency_key'],
      {
        unique: true,
        name: 'uniq_mcp_idempotency',
      }
    );
  },

  async down(queryInterface) {
    await queryInterface.dropTable('mcp_idempotency_keys');
    await queryInterface.dropTable('mcp_audit_logs');
    await queryInterface.dropTable('mcp_credentials');
  },
};
