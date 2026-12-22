const { DataTypes } = require('sequelize');
const bcrypt = require('bcryptjs');

module.exports = (sequelize) => {
  const User = sequelize.define(
    'User',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      name: {
        type: DataTypes.STRING(120),
        allowNull: false,
      },
      email: {
        type: DataTypes.STRING(191),
        allowNull: false,
        unique: true,
      },
      passwordHash: {
        type: DataTypes.STRING(255),
        allowNull: false,
        field: 'password_hash',
      },
      role: {
        type: DataTypes.ENUM('Administrator', 'Developer', 'Tester'),
        allowNull: false,
        defaultValue: 'Developer',
      },
      additionalRole: {
        type: DataTypes.ENUM('Administrator', 'Developer', 'Tester'),
        allowNull: true,
        defaultValue: null,
        field: 'additional_role',
      },
      displayRole: {
        type: DataTypes.STRING(100),
        allowNull: false,
        defaultValue: 'Team Member / Tester',
        field: 'display_role',
      },
      avatarInitial: {
        type: DataTypes.STRING(4),
        allowNull: false,
        field: 'avatar_initial',
      },
      avatarTone: {
        type: DataTypes.ENUM('blue', 'purple', 'green'),
        allowNull: false,
        defaultValue: 'blue',
        field: 'avatar_tone',
      },
      avatarUrl: {
        type: DataTypes.STRING(512),
        allowNull: true,
        defaultValue: null,
        field: 'avatar_url',
      },
      isActive: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_active',
      },
      whatsappPhone: {
        type: DataTypes.STRING(24),
        allowNull: false,
        defaultValue: '',
        field: 'whatsapp_phone',
      },
    },
    {
      tableName: 'users',
      timestamps: true,
      underscored: true,
    }
  );

  User.prototype.comparePassword = function comparePassword(candidate) {
    return bcrypt.compare(candidate, this.passwordHash);
  };

  return User;
};
