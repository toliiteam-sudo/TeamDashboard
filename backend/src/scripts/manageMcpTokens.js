#!/usr/bin/env node
require('../config/loadEnv');

const { sequelize, User, McpCredential } = require('../models/sql');
const {
  createCredentialRecord,
  generateRawMcpToken,
  parseScopes,
  parseAllowedProjectIds,
} = require('../middleware/mcpAuth');

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        args[key] = next;
        i += 1;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function printUsage() {
  console.log(`
TOLII MCP Credential Manager

Usage:
  node src/scripts/manageMcpTokens.js create --email <user@tolii.in> --name "<Label>" [options]
  node src/scripts/manageMcpTokens.js list [--email <user@tolii.in>]
  node src/scripts/manageMcpTokens.js rotate --id <credentialId>
  node src/scripts/manageMcpTokens.js revoke --id <credentialId>

Options for create:
  --client         antigravity | opencode | opencode-mobile | other (default: other)
  --scopes         Comma-separated: read,write,delete (default: read,write)
  --projects       Comma-separated project keys or IDs (optional; default: all authorized projects)
  --expires-days   Expiry duration in days (optional; omit for non-expiring token)
`);
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];

  if (!command || args.help) {
    printUsage();
    return;
  }

  await sequelize.authenticate();

  if (command === 'create') {
    const email = String(args.email || '').trim().toLowerCase();
    const name = String(args.name || '').trim();
    if (!email || !name) {
      throw new Error('--email and --name are required for create.');
    }

    const user = await User.findOne({ where: { email } });
    if (!user || !user.isActive) {
      throw new Error(`Active user not found for email: ${email}`);
    }

    const scopes = args.scopes
      ? String(args.scopes)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : ['read', 'write'];
    const projects = args.projects
      ? String(args.projects)
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean)
      : [];
    const expiresDays = args['expires-days'] ? Number(args['expires-days']) : null;

    const { credential, rawToken } = await createCredentialRecord({
      userId: user.id,
      name,
      clientType: args.client || 'other',
      scopes,
      allowedProjectIdentifiers: projects,
      expiresDays,
      createdById: user.id,
    });

    console.log('\nMCP credential created successfully:');
    console.log(`  ID:         ${credential.id}`);
    console.log(`  Name:       ${credential.name}`);
    console.log(`  Client:     ${credential.clientType}`);
    console.log(`  User:       ${user.name} <${user.email}> (${user.role})`);
    console.log(`  Scopes:     ${parseScopes(credential).join(', ')}`);
    console.log(`  Projects:   ${parseAllowedProjectIds(credential)?.join(', ') || 'ALL authorized projects'}`);
    console.log(`  Expires At: ${credential.expiresAt ? credential.expiresAt.toISOString() : 'Never'}`);
    console.log(`\n  BEARER TOKEN (copy now — it will NEVER be shown again):`);
    console.log(`  ${rawToken}\n`);
    return;
  }

  if (command === 'list') {
    const where = {};
    if (args.email) {
      const user = await User.findOne({ where: { email: String(args.email).trim().toLowerCase() } });
      if (!user) {
        console.log('No matching user.');
        return;
      }
      where.userId = user.id;
    }

    const rows = await McpCredential.findAll({
      where,
      include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email', 'role'] }],
      order: [['id', 'ASC']],
    });

    if (rows.length === 0) {
      console.log('No MCP credentials found.');
      return;
    }

    for (const row of rows) {
      const status = row.revokedAt
        ? `REVOKED (${row.revokedAt.toISOString()})`
        : row.expiresAt && new Date(row.expiresAt) <= new Date()
          ? `EXPIRED (${row.expiresAt.toISOString()})`
          : 'ACTIVE';
      console.log(
        `#${row.id} | ${row.name} [${row.clientType}] | ${row.tokenPrefix}... | User: ${row.user?.email || row.userId} | Scopes: ${parseScopes(row).join(',')} | Projects: ${parseAllowedProjectIds(row)?.join(',') || 'ALL'} | Status: ${status}`
      );
    }
    return;
  }

  if (command === 'rotate') {
    const id = Number(args.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('--id <credentialId> is required for rotate.');
    }
    const credential = await McpCredential.findByPk(id, {
      include: [{ model: User, as: 'user' }],
    });
    if (!credential) {
      throw new Error(`Credential #${id} not found.`);
    }
    if (credential.revokedAt) {
      throw new Error(`Credential #${id} is revoked and cannot be rotated. Create a new credential instead.`);
    }

    const { rawToken, tokenPrefix, tokenHash } = generateRawMcpToken();
    await credential.update({ tokenPrefix, tokenHash });

    console.log(`\nRotated MCP credential #${credential.id} (${credential.name}) for ${credential.user?.email}:`);
    console.log(`\n  NEW BEARER TOKEN (copy now — previous token is now invalid):`);
    console.log(`  ${rawToken}\n`);
    return;
  }

  if (command === 'revoke') {
    const id = Number(args.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('--id <credentialId> is required for revoke.');
    }
    const credential = await McpCredential.findByPk(id);
    if (!credential) {
      throw new Error(`Credential #${id} not found.`);
    }
    if (credential.revokedAt) {
      console.log(`Credential #${id} is already revoked.`);
      return;
    }
    await credential.update({ revokedAt: new Date() });
    console.log(`Credential #${id} (${credential.name}) has been revoked.`);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

run()
  .catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close().catch(() => {});
  });
