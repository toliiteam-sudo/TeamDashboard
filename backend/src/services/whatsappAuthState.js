const crypto = require('crypto');
const { WhatsappAuthCred, WhatsappAuthKey } = require('../models/sql');

const DEFAULT_SESSION_ID = 'tolii_primary';
let warnedMissingDedicatedKey = false;

function getEncryptionKey() {
  const dedicated = String(process.env.WHATSAPP_AUTH_SECRET || '').trim();
  const fallback = String(process.env.JWT_SECRET || '').trim();
  const raw = dedicated || fallback;

  if (!raw) {
    throw new Error(
      'WHATSAPP_AUTH_SECRET (or JWT_SECRET) is required to encrypt WhatsApp credentials.'
    );
  }

  if (!dedicated && !warnedMissingDedicatedKey && process.env.NODE_ENV !== 'test') {
    warnedMissingDedicatedKey = true;
    console.warn(
      '[whatsappAuthState] WHATSAPP_AUTH_SECRET is not set; using key derived from JWT_SECRET.'
    );
  }

  return crypto
    .createHash('sha256')
    .update(`tolii-whatsapp-aes256gcm-v1:${raw}`)
    .digest();
}

function encryptPayload(plainText) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptPayload(storedValue) {
  const str = String(storedValue || '');
  if (!str.startsWith('enc:v1:')) {
    return str;
  }

  const parts = str.split(':');
  if (parts.length !== 5) {
    throw new Error('Corrupted encrypted WhatsApp session payload.');
  }

  const iv = Buffer.from(parts[2], 'hex');
  const tag = Buffer.from(parts[3], 'hex');
  const ciphertext = Buffer.from(parts[4], 'hex');
  const key = getEncryptionKey();

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

async function hasMysqlAuthCreds(sessionId = DEFAULT_SESSION_ID) {
  const row = await WhatsappAuthCred.findByPk(sessionId, { attributes: ['sessionId'] });
  return Boolean(row);
}

async function clearMysqlAuthState(sessionId = DEFAULT_SESSION_ID) {
  await Promise.all([
    WhatsappAuthCred.destroy({ where: { sessionId } }),
    WhatsappAuthKey.destroy({ where: { sessionId } }),
  ]);
}

/**
 * Custom Sequelize-backed AuthenticationState for @whiskeysockets/baileys.
 * Persists credentials and Signal keys encrypted in MySQL so Hostinger redeploys never wipe auth.
 */
async function useMysqlAuthState(baileys, sessionId = DEFAULT_SESSION_ID) {
  const { initAuthCreds, BufferJSON } = baileys;

  const readCreds = async () => {
    const existing = await WhatsappAuthCred.findByPk(sessionId);
    if (existing && existing.data) {
      const json = decryptPayload(existing.data);
      return JSON.parse(json, BufferJSON.reviver);
    }

    const freshCreds = initAuthCreds();
    const serialized = encryptPayload(JSON.stringify(freshCreds, BufferJSON.replacer));
    await WhatsappAuthCred.upsert({
      sessionId,
      data: serialized,
    });
    return freshCreds;
  };

  const creds = await readCreds();

  const saveCreds = async () => {
    const serialized = encryptPayload(JSON.stringify(creds, BufferJSON.replacer));
    await WhatsappAuthCred.upsert({
      sessionId,
      data: serialized,
    });
  };

  const keys = {
    get: async (type, ids) => {
      const idList = Array.isArray(ids) ? ids.filter(Boolean) : [];
      if (idList.length === 0) return {};

      const rows = await WhatsappAuthKey.findAll({
        where: {
          sessionId,
          keyType: String(type),
          keyId: idList.map((id) => String(id)),
        },
      });

      const byId = {};
      for (const row of rows) {
        try {
          const json = decryptPayload(row.data);
          byId[row.keyId] = JSON.parse(json, BufferJSON.reviver);
        } catch (err) {
          console.error(
            `[whatsappAuthState] Failed to decode key ${type}/${row.keyId}: ${err.message}`
          );
        }
      }
      return byId;
    },

    set: async (data) => {
      const tasks = [];
      for (const type of Object.keys(data || {})) {
        const typeBucket = data[type] || {};
        for (const id of Object.keys(typeBucket)) {
          const value = typeBucket[id];
          const keyType = String(type);
          const keyId = String(id);

          if (value !== null && value !== undefined) {
            const encrypted = encryptPayload(JSON.stringify(value, BufferJSON.replacer));
            tasks.push(
              WhatsappAuthKey.upsert({
                sessionId,
                keyType,
                keyId,
                data: encrypted,
              })
            );
          } else {
            tasks.push(
              WhatsappAuthKey.destroy({
                where: {
                  sessionId,
                  keyType,
                  keyId,
                },
              })
            );
          }
        }
      }
      await Promise.all(tasks);
    },
  };

  return {
    state: { creds, keys },
    saveCreds,
  };
}

module.exports = {
  DEFAULT_SESSION_ID,
  encryptPayload,
  decryptPayload,
  hasMysqlAuthCreds,
  clearMysqlAuthState,
  useMysqlAuthState,
};
