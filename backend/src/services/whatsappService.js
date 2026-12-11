const { WhatsappSettings } = require('../models/sql');
const {
  DEFAULT_SESSION_ID,
  hasMysqlAuthCreds,
  clearMysqlAuthState,
  useMysqlAuthState,
} = require('./whatsappAuthState');

const RECONNECT_DELAYS_MS = [3000, 6000, 15000, 30000, 60000];
const QR_TTL_MS = 60000;

let baileysPromise = null;
let boomPromise = null;
let pinoPromise = null;
let qrcodePromise = null;

async function loadBaileysDeps() {
  if (!baileysPromise) baileysPromise = import('@whiskeysockets/baileys');
  if (!boomPromise) boomPromise = import('@hapi/boom');
  if (!pinoPromise) pinoPromise = import('pino');
  if (!qrcodePromise) qrcodePromise = import('qrcode');

  const [baileysMod, boomMod, pinoMod, qrcodeMod] = await Promise.all([
    baileysPromise,
    boomPromise,
    pinoPromise,
    qrcodePromise,
  ]);

  return {
    baileys: baileysMod,
    makeWASocket: baileysMod.default || baileysMod.makeWASocket,
    Boom: boomMod.Boom || boomMod.default,
    pino: pinoMod.default || pinoMod,
    qrcode: qrcodeMod.default || qrcodeMod,
  };
}

class WhatsappService {
  constructor() {
    this.sock = null;
    this.connectionStatus = 'disconnected';
    this.qrDataUrl = null;
    this.qrExpiresAt = null;
    this.lastError = '';
    this.connectedPhone = '';
    this.connectedName = '';
    this.reconnectAttempt = 0;
    this.reconnectTimer = null;
    this.connectPromise = null;
    this.manualDisconnect = false;
    this.onConnectedHandlers = new Set();
    this.testTransport = null;
    this.groupMetaCache = new Map();
  }

  isEnabledByEnv() {
    return process.env.WHATSAPP_ENABLED !== 'false';
  }

  onConnected(handler) {
    this.onConnectedHandlers.add(handler);
    return () => this.onConnectedHandlers.delete(handler);
  }

  setTestTransport(transport) {
    this.testTransport = transport;
    if (!transport) {
      this.connectionStatus = 'disconnected';
      this.connectedPhone = '';
      this.connectedName = '';
    }
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  async persistSettingsStatus(patch = {}) {
    try {
      const [settings] = await WhatsappSettings.findOrCreate({
        where: { settingKey: 'default' },
        defaults: { settingKey: 'default' },
      });
      await settings.update(patch);
    } catch (err) {
      console.error(`[whatsappService] Failed to persist settings status: ${err.message}`);
    }
  }

  getRuntimeStatus() {
    const qrValid =
      Boolean(this.qrDataUrl) &&
      (!this.qrExpiresAt || Date.now() < new Date(this.qrExpiresAt).getTime());

    return {
      envEnabled: this.isEnabledByEnv(),
      connectionStatus: this.connectionStatus,
      isConnected: this.connectionStatus === 'connected',
      qrDataUrl: qrValid ? this.qrDataUrl : null,
      qrExpiresAt: qrValid ? this.qrExpiresAt : null,
      connectedPhone: this.connectedPhone,
      connectedName: this.connectedName,
      lastError: this.lastError,
    };
  }

  async initializeIfAuthenticated() {
    if (!this.isEnabledByEnv()) {
      return;
    }
    try {
      const hasCreds = await hasMysqlAuthCreds(DEFAULT_SESSION_ID);
      if (hasCreds) {
        await this.connect();
      }
    } catch (err) {
      console.error(`[whatsappService] Startup auto-connect error: ${err.message}`);
      this.lastError = err.message;
      await this.persistSettingsStatus({
        connectionStatus: 'error',
        lastError: err.message,
      });
    }
  }

  async connect() {
    if (!this.isEnabledByEnv()) {
      const err = new Error('WhatsApp automation is disabled by WHATSAPP_ENABLED=false.');
      err.statusCode = 400;
      throw err;
    }

    if (this.testTransport) {
      this.connectionStatus = 'connected';
      this.connectedPhone = this.testTransport.phone || '0000000000';
      this.connectedName = this.testTransport.name || 'Test WhatsApp';
      this.qrDataUrl = null;
      this.lastError = '';
      await this.persistSettingsStatus({
        connectionStatus: 'connected',
        connectedPhone: this.connectedPhone,
        connectedName: this.connectedName,
        lastConnectedAt: new Date(),
        lastError: '',
      });
      return this.getRuntimeStatus();
    }

    if (this.connectionStatus === 'connected' && this.sock) {
      return this.getRuntimeStatus();
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.manualDisconnect = false;
    this.clearReconnectTimer();

    this.connectPromise = this.#openSocket().finally(() => {
      this.connectPromise = null;
    });

    return this.connectPromise;
  }

  async #openSocket() {
    const { baileys, makeWASocket, pino, qrcode } = await loadBaileysDeps();
    const {
      DisconnectReason,
      Browsers,
      fetchLatestBaileysVersion,
      makeCacheableSignalKeyStore,
    } = baileys;

    this.connectionStatus = 'connecting';
    this.lastError = '';
    await this.persistSettingsStatus({
      connectionStatus: 'connecting',
      lastError: '',
    });

    const logger = pino({ level: process.env.WHATSAPP_LOG_LEVEL || 'silent' });
    const { state, saveCreds } = await useMysqlAuthState(baileys, DEFAULT_SESSION_ID);

    let waVersion;
    try {
      const versionInfo = await fetchLatestBaileysVersion();
      if (Array.isArray(versionInfo?.version)) {
        waVersion = versionInfo.version;
      }
    } catch {
      waVersion = undefined;
    }

    if (this.sock) {
      try {
        this.sock.ev.removeAllListeners();
        this.sock.end(undefined);
      } catch {
        // Ignore cleanup errors for stale socket
      }
      this.sock = null;
    }

    const sock = makeWASocket({
      ...(waVersion ? { version: waVersion } : {}),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
    });

    this.sock = sock;

    sock.ev.on('creds.update', async () => {
      try {
        await saveCreds();
      } catch (err) {
        console.error(`[whatsappService] Failed saving creds to MySQL: ${err.message}`);
      }
    });

    sock.ev.on('connection.update', async (update) => {
      if (this.sock !== sock) return;

      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          this.qrDataUrl = await qrcode.toDataURL(qr, { width: 280, margin: 2 });
          this.qrExpiresAt = new Date(Date.now() + QR_TTL_MS).toISOString();
          this.connectionStatus = 'qr_ready';
          this.lastError = '';
          await this.persistSettingsStatus({
            connectionStatus: 'qr_ready',
            lastError: '',
          });
        } catch (qrErr) {
          console.error(`[whatsappService] QR encode error: ${qrErr.message}`);
        }
      }

      if (connection === 'open') {
        this.reconnectAttempt = 0;
        this.qrDataUrl = null;
        this.qrExpiresAt = null;
        this.connectionStatus = 'connected';
        this.lastError = '';

        const rawId = String(sock.user?.id || '');
        const phone = rawId.split(':')[0].split('@')[0] || '';
        this.connectedPhone = phone;
        this.connectedName = sock.user?.name || '';

        await this.persistSettingsStatus({
          connectionStatus: 'connected',
          connectedPhone: this.connectedPhone,
          connectedName: this.connectedName,
          lastConnectedAt: new Date(),
          lastError: '',
        });

        for (const handler of this.onConnectedHandlers) {
          Promise.resolve(handler()).catch((err) => {
            console.error(`[whatsappService] onConnected handler failed: ${err.message}`);
          });
        }
      }

      if (connection === 'close') {
        this.qrDataUrl = null;
        this.qrExpiresAt = null;

        const errObj = lastDisconnect?.error;
        const statusCode = errObj?.output?.statusCode;
        const reasonMessage = errObj?.message || (statusCode ? `Disconnect code ${statusCode}` : 'Connection closed');

        if (this.manualDisconnect) {
          this.connectionStatus = 'disconnected';
          this.lastError = '';
          await this.persistSettingsStatus({
            connectionStatus: 'disconnected',
            lastError: '',
          });
          return;
        }

        if (statusCode === DisconnectReason.loggedOut) {
          this.sock = null;
          this.connectionStatus = 'logged_out';
          this.connectedPhone = '';
          this.connectedName = '';
          this.lastError = 'WhatsApp session logged out. Please reconnect and scan a new QR code.';
          await clearMysqlAuthState(DEFAULT_SESSION_ID).catch(() => {});
          await this.persistSettingsStatus({
            connectionStatus: 'logged_out',
            connectedPhone: '',
            connectedName: '',
            lastError: this.lastError,
          });
          return;
        }

        if (statusCode === DisconnectReason.connectionReplaced) {
          this.sock = null;
          this.connectionStatus = 'conflict';
          this.lastError =
            'WhatsApp session was replaced by another connection (code 440). Reconnect manually if needed.';
          await this.persistSettingsStatus({
            connectionStatus: 'conflict',
            lastError: this.lastError,
          });
          return;
        }

        this.connectionStatus = 'reconnecting';
        this.lastError = reasonMessage;
        await this.persistSettingsStatus({
          connectionStatus: 'reconnecting',
          lastError: reasonMessage,
        });

        const delayMs =
          statusCode === DisconnectReason.restartRequired
            ? 1500
            : RECONNECT_DELAYS_MS[
                Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)
              ];
        this.reconnectAttempt += 1;

        this.clearReconnectTimer();
        this.reconnectTimer = setTimeout(() => {
          this.connect().catch((err) => {
            console.error(`[whatsappService] Reconnect attempt failed: ${err.message}`);
          });
        }, delayMs);
        if (typeof this.reconnectTimer.unref === 'function') {
          this.reconnectTimer.unref();
        }
      }
    });

    return this.getRuntimeStatus();
  }

  async disconnect({ clearAuth = true } = {}) {
    this.manualDisconnect = true;
    this.clearReconnectTimer();
    this.qrDataUrl = null;
    this.qrExpiresAt = null;
    this.reconnectAttempt = 0;

    if (this.testTransport) {
      this.connectionStatus = 'disconnected';
      this.connectedPhone = '';
      this.connectedName = '';
      this.lastError = '';
      if (clearAuth) await clearMysqlAuthState(DEFAULT_SESSION_ID).catch(() => {});
      await this.persistSettingsStatus({
        connectionStatus: 'disconnected',
        connectedPhone: '',
        connectedName: '',
        lastError: '',
      });
      return this.getRuntimeStatus();
    }

    const currentSock = this.sock;
    this.sock = null;
    if (currentSock) {
      try {
        if (clearAuth && this.connectionStatus === 'connected') {
          await currentSock.logout();
        }
      } catch {
        // Ignore logout errors if socket already closed
      }
      try {
        currentSock.ev.removeAllListeners();
        currentSock.end(undefined);
      } catch {
        // Ignore end errors
      }
    }

    if (clearAuth) {
      await clearMysqlAuthState(DEFAULT_SESSION_ID).catch(() => {});
    }

    this.connectionStatus = 'disconnected';
    this.connectedPhone = '';
    this.connectedName = '';
    this.lastError = '';
    await this.persistSettingsStatus({
      connectionStatus: 'disconnected',
      connectedPhone: '',
      connectedName: '',
      lastError: '',
    });

    return this.getRuntimeStatus();
  }

  async listGroups() {
    if (this.testTransport?.listGroups) {
      return this.testTransport.listGroups();
    }

    if (!this.sock || this.connectionStatus !== 'connected') {
      const err = new Error('Connect WhatsApp via QR code before fetching groups.');
      err.statusCode = 400;
      throw err;
    }

    const groupsMap = await this.sock.groupFetchAllParticipating();
    const groups = Object.values(groupsMap || {})
      .filter((g) => g && g.id && String(g.id).endsWith('@g.us'))
      .map((g) => ({
        jid: g.id,
        subject: g.subject || g.id,
        participantCount: Array.isArray(g.participants) ? g.participants.length : 0,
      }))
      .sort((a, b) => a.subject.localeCompare(b.subject));

    return groups;
  }

  async getCachedGroupMetadata(groupJid) {
    const cached = this.groupMetaCache.get(groupJid);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.meta;
    }
    if (!this.sock || typeof this.sock.groupMetadata !== 'function') {
      return null;
    }
    const meta = await this.sock.groupMetadata(groupJid);
    if (meta) {
      this.groupMetaCache.set(groupJid, {
        meta,
        expiresAt: Date.now() + 5 * 60 * 1000,
      });
    }
    return meta;
  }

  /**
   * Maps phone-based JIDs (`91...@s.whatsapp.net`) to the group's participant `@lid`
   * when `addressingMode === 'lid'` so WhatsApp renders a real blue clickable @tag.
   */
  async resolveGroupMentions(groupJid, text, mentions = [], groupMetaOverride = null) {
    const cleanMentions = Array.isArray(mentions)
      ? [...new Set(mentions.map((j) => String(j || '').trim()).filter(Boolean))]
      : [];

    if (cleanMentions.length === 0) {
      return { text, mentions: [] };
    }

    try {
      const meta = groupMetaOverride || (await this.getCachedGroupMetadata(groupJid));
      if (!meta || meta.addressingMode !== 'lid' || !Array.isArray(meta.participants)) {
        return { text, mentions: cleanMentions };
      }

      const pnToLid = new Map();
      for (const p of meta.participants) {
        const pnDigits = String(p?.phoneNumber || '').split('@')[0];
        const idStr = String(p?.id || '');
        const idPart = idStr.split('@')[0];
        if (pnDigits && idStr && idPart) {
          pnToLid.set(pnDigits, { jid: idStr, idPart });
        }
      }

      let resolvedText = text;
      const resolvedMentions = [];
      for (const jid of cleanMentions) {
        const digits = jid.split('@')[0];
        const mapped = pnToLid.get(digits);
        if (mapped) {
          resolvedText = resolvedText.split(`@${digits}`).join(`@${mapped.idPart}`);
          resolvedMentions.push(mapped.jid);
        } else {
          resolvedMentions.push(jid);
        }
      }

      return {
        text: resolvedText,
        mentions: [...new Set(resolvedMentions)],
      };
    } catch {
      return { text, mentions: cleanMentions };
    }
  }

  async sendGroupMessage(groupJid, text, mentions = []) {
    const cleanJid = String(groupJid || '').trim();
    if (!cleanJid || !cleanJid.endsWith('@g.us')) {
      throw new Error('A valid WhatsApp group JID (@g.us) is required.');
    }

    const body = String(text || '').trim();
    if (!body) {
      throw new Error('WhatsApp message text cannot be empty.');
    }

    const cleanMentions = Array.isArray(mentions)
      ? [...new Set(mentions.map((j) => String(j || '').trim()).filter(Boolean))]
      : [];

    if (this.testTransport) {
      if (this.connectionStatus !== 'connected') {
        throw new Error('WhatsApp is not connected.');
      }
      const res = await this.testTransport.sendGroupMessage(cleanJid, body, cleanMentions);
      return res?.key?.id || `test-msg-${Date.now()}`;
    }

    if (!this.sock || this.connectionStatus !== 'connected') {
      throw new Error(`WhatsApp socket is ${this.connectionStatus}.`);
    }

    const resolved = await this.resolveGroupMentions(cleanJid, body, cleanMentions);
    const payload =
      resolved.mentions.length > 0
        ? { text: resolved.text, mentions: resolved.mentions }
        : { text: resolved.text };
    const sent = await this.sock.sendMessage(cleanJid, payload);
    return sent?.key?.id || '';
  }

  async shutdown() {
    this.manualDisconnect = true;
    this.clearReconnectTimer();
    const currentSock = this.sock;
    this.sock = null;
    if (currentSock) {
      try {
        currentSock.ev.removeAllListeners();
        currentSock.end(undefined);
      } catch {
        // Ignore shutdown errors
      }
    }
  }
}

module.exports = new WhatsappService();
module.exports.WhatsappService = WhatsappService;
