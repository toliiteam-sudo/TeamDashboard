require('../config/loadEnv');
const bcrypt = require('bcryptjs');
const { sequelize, User, WorkspaceSettings } = require('../models/sql');

async function seedAdmin() {
  const email = (process.env.SEED_ADMIN_EMAIL || 'admin@tolii.local').toLowerCase().trim();
  const password = process.env.SEED_ADMIN_PASSWORD || 'Admin@12345';
  const name = process.env.SEED_ADMIN_NAME || 'Workspace Admin';

  try {
    await sequelize.authenticate();

    await WorkspaceSettings.findOrCreate({
      where: { settingKey: 'default' },
      defaults: { settingKey: 'default' },
    });

    const existing = await User.findOne({ where: { email } });
    if (existing) {
      console.log(`Admin user already exists: ${existing.email} (${existing.role})`);
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const admin = await User.create({
      name,
      email,
      passwordHash,
      role: 'Administrator',
      displayRole: 'Administrator',
      avatarInitial: name.charAt(0).toUpperCase(),
      avatarTone: 'blue',
      isActive: true,
    });

    console.log(`Seeded Administrator user: ${admin.email}`);
  } finally {
    await sequelize.close();
  }
}

seedAdmin().catch((err) => {
  console.error('Failed to seed admin user:', err.message);
  process.exit(1);
});
