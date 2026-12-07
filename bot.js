/**
 * 🛡️ SARAWAT PRANARAI DISCORD BOT (VERSION 4.2)
 * ระบบบอทสารวัตรนักเรียน โรงเรียนพระนารายณ์ — Modular Entrypoint
 */

process.noDeprecation = true;

const Discord = require('discord.js');
const { Client, GatewayIntentBits, Events, ActivityType, ButtonStyle, MessageFlags } = Discord;
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const { generateCardHTML } = require('./card_template');
const { uploadToGoogleDrive } = require('./services/gdrive_service');
const { analyzeLostItemImage } = require('./services/lost_ai_service');
const { initLogger, logError, logWarn } = require('./services/logger');
const rateLimiterPath = fs.existsSync(path.join(__dirname, 'services', 'rateLimiter.js'))
  ? path.join(__dirname, 'services', 'rateLimiter')
  : path.join(__dirname, 'bot', 'services', 'rateLimiter');
const { checkRateLimit } = require(rateLimiterPath);
const stateStorePath = fs.existsSync(path.join(__dirname, 'services', 'stateStore.js'))
  ? path.join(__dirname, 'services', 'stateStore')
  : path.join(__dirname, 'bot', 'services', 'stateStore');
const stateStore = require(stateStorePath);

const sharedCoreRaw = require('./lib/shared_core');
const sharedCore = {
  ...sharedCoreRaw,
  sharedGetWebDashboardUrl: sharedCoreRaw.getWebDashboardUrl
};

const PORT = process.env.PORT || 10000;

function createSafeSupabaseClient(url, key, context = 'BOT') {
  if (url && key) {
    try {
      return createClient(url, key);
    } catch (e) {
      console.warn(`[${context}] ⚠️ ไม่สามารถเชื่อมต่อ Supabase:`, e.message);
    }
  } else {
    console.warn(`[${context}] ⚠️ ขาดค่า SUPABASE_URL หรือ SUPABASE_SERVICE_ROLE_KEY - ใช้งาน Safe Mock Fallback`);
  }

  const dummyChain = {
    select: () => dummyChain,
    insert: () => dummyChain,
    upsert: () => dummyChain,
    update: () => dummyChain,
    delete: () => dummyChain,
    eq: () => dummyChain,
    neq: () => dummyChain,
    gt: () => dummyChain,
    lt: () => dummyChain,
    in: () => dummyChain,
    is: () => dummyChain,
    or: () => dummyChain,
    order: () => dummyChain,
    limit: () => dummyChain,
    range: () => dummyChain,
    single: async () => ({ data: null, error: new Error('Supabase unconfigured') }),
    maybeSingle: async () => ({ data: null, error: null }),
    then: (resolve) => resolve({ data: [], error: null })
  };

  return {
    __isMock: true,
    from: () => dummyChain,
    storage: {
      from: () => ({
        upload: async () => ({ data: null, error: new Error('Supabase storage unconfigured') }),
        getPublicUrl: () => ({ data: { publicUrl: '' } }),
        remove: async () => ({ data: null, error: null })
      })
    }
  };
}

const supabase = createSafeSupabaseClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, 'BOT');


const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages
  ]
});

initLogger({ client, supabase });
stateStore.init(supabase);

client.on('error', err => {
  logWarn('Discord Client Error', err);
});
process.on('unhandledRejection', reason => {
  logError('Unhandled Rejection', reason);
});
process.on('uncaughtException', err => {
  logError('Uncaught Exception', err);
});

// Persistent state Maps backed by Supabase `bot_sessions`
const tempAttendanceSheets = stateStore.createPersistentMap('tempAttendanceSheets');
const pendingPhotoUploads = stateStore.createPersistentMap('pendingPhotoUploads');
const pendingPhotoConfirmations = stateStore.createPersistentMap('pendingPhotoConfirmations');
const activeServicePhotoSessions = stateStore.createPersistentMap('activeServicePhotoSessions');
const pendingPromptMessages = stateStore.createPersistentMap('pendingPromptMessages');
const pendingLostReports = stateStore.createPersistentMap('pendingLostReports');
const inspectionDrafts = stateStore.createPersistentMap('inspectionDrafts');
const pendingApprovalMessages = stateStore.createPersistentMap('pendingApprovalMessages');

function storeTempAttendanceSheet(html, dayName) {
  const id = require('crypto').randomBytes(6).toString('hex');
  const ttl = 60 * 60 * 1000;
  tempAttendanceSheets.set(id, {
    html,
    dayName,
    createdAt: Date.now(),
    expiresAt: Date.now() + ttl
  });
  try {
    if (supabase && supabase.storage) {
      const buf = Buffer.from(html, 'utf-8');
      supabase.storage.from('sarawat-photos')
        .upload(`temp-sheets/${id}.html`, buf, { contentType: 'text/html; charset=utf-8', upsert: true })
        .catch(() => {});
    }
  } catch (err) {}
  return id;
}

const cleanupSheetsTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, item] of tempAttendanceSheets.entries()) {
    if (now > item.expiresAt) tempAttendanceSheets.delete(id);
  }
}, 5 * 60 * 1000);
if (cleanupSheetsTimer.unref) cleanupSheetsTimer.unref();

const mapTtlSweeperTimer = setInterval(() => {
  const now = Date.now();
  for (const [id, item] of pendingPhotoUploads.entries()) {
    if (item?.timestamp && (now - item.timestamp > 15 * 60 * 1000)) pendingPhotoUploads.delete(id);
  }
  for (const [userId, item] of activeServicePhotoSessions.entries()) {
    if (item?.timestamp && (now - item.timestamp > 15 * 60 * 1000)) activeServicePhotoSessions.delete(userId);
  }
  for (const [id, item] of pendingPhotoConfirmations.entries()) {
    if (item?.timestamp && (now - item.timestamp > 20 * 60 * 1000)) pendingPhotoConfirmations.delete(id);
  }
  for (const [userId, draft] of inspectionDrafts.entries()) {
    if (draft?.updatedAt && (now - draft.updatedAt > 30 * 60 * 1000)) inspectionDrafts.delete(userId);
  }
}, 10 * 60 * 1000);
if (mapTtlSweeperTimer.unref) mapTtlSweeperTimer.unref();

const UNHANDLED = Symbol('UNHANDLED');
const ctx = {
  client,
  supabase,
  Discord,
  sharedCore,
  stateStore,
  PORT,
  botRoot: __dirname,
  uploadToGoogleDrive,
  analyzeLostItemImage,
  generateCardHTML,
  logError,
  logWarn,
  UNHANDLED,
  storeTempAttendanceSheet,
  maps: {
    tempAttendanceSheets,
    pendingPhotoUploads,
    pendingPhotoConfirmations,
    activeServicePhotoSessions,
    pendingPromptMessages,
    pendingLostReports,
    inspectionDrafts,
    pendingApprovalMessages
  }
};

// Build modular subsystems in acyclic DAG order and bind onto ctx
const { createHelpers } = require('./lib/helpers');
Object.assign(ctx, createHelpers(ctx));

const { createAttendanceSheets } = require('./sheets/attendanceHtml');
Object.assign(ctx, createAttendanceSheets(ctx));

const { createChannels } = require('./lib/channels');
Object.assign(ctx, createChannels(ctx));

const { createAdminOps } = require('./lib/adminOps');
Object.assign(ctx, createAdminOps(ctx));

const { createLostFoundDrafts } = require('./lib/lostFoundDrafts');
Object.assign(ctx, createLostFoundDrafts(ctx));

const { createPatrolHelpers } = require('./lib/patrolHelpers');
Object.assign(ctx, createPatrolHelpers(ctx));

const { slashCommands, handleSlashCommands } = require('./handlers/commands');
const { registerMessageCreateHandler } = require('./handlers/messageCreate');
const { handleAttendanceDispatchAdmin } = require('./handlers/attendanceDispatchAdmin');
const { handleLostFoundInteractions } = require('./handlers/lostFound');
const { handleVerifyInteractions } = require('./handlers/verify');
const { handleLeaveAndPatrolInteractions } = require('./handlers/leaveAndPatrol');
const { handleProfileEditAndDutyInteractions } = require('./handlers/profileEditAndDuty');
const { handleLeadershipAndCasesInteractions } = require('./handlers/leadershipAndCases');

// Ready lifecycle
client.once(Events.ClientReady || 'ready', async () => {
  const guildName = client.guilds.cache.get(process.env.GUILD_ID)?.name || 'Guild';
  console.log(`[SARAWAT-BOT] Online: ${client.user.tag} | ${guildName} | Port: ${PORT}`);
  await stateStore.hydrateIntoMaps({
    tempAttendanceSheets,
    pendingPhotoUploads,
    pendingPhotoConfirmations,
    activeServicePhotoSessions,
    pendingPromptMessages,
    pendingLostReports,
    inspectionDrafts,
    pendingApprovalMessages
  }).catch(() => {});

  try {
    client.user.setPresence({
      activities: [{
        name: '🛡️ ปฏิบัติหน้าที่สารวัตรนักเรียน | ร.ร.พระนารายณ์',
        type: ActivityType.Custom,
        state: '🛡️ ปฏิบัติหน้าที่สารวัตรนักเรียน | ร.ร.พระนารายณ์'
      }],
      status: 'online'
    });
  } catch (e) {}

  // ลงทะเบียน Discord Slash Commands (/) อัตโนมัติทันที
  try {
    const targetGuild = client.guilds.cache.get(process.env.GUILD_ID) || client.guilds.cache.first();
    const commandsJson = slashCommands.map(c => c.toJSON());
    if (targetGuild) {
      await targetGuild.commands.set(commandsJson);
      console.log(`[SARAWAT-BOT] Registered ${commandsJson.length} slash commands to guild: ${targetGuild.name}`);
    }
    // ล้าง Global Commands เพื่อป้องกันไม่ให้คำสั่งขึ้นซ้ำ 2 ชุดในเซิร์ฟเวอร์
    if (client.application) {
      await client.application.commands.set([]);
    }
  } catch (err) {
    console.warn('[SARAWAT-BOT] Slash commands registration notice:', err.message);
  }

  // 🧹 เมื่อบอทเริ่มทำงาน / รีสตาร์ต / อัปเดต: เคลียร์ข้อความเก่าและติดตั้งแผงฟีเจอร์เวอร์ชันล่าสุดทุกช่องอัตโนมัติ (ไม่ใช่ D-DAY ข้อมูลไม่หาย)
  try {
    const targetGuild = client.guilds.cache.get(process.env.GUILD_ID) || client.guilds.cache.first();
    if (targetGuild) {
      // ตรวจสอบและสร้างห้องคลังเก็บรูปสำรองถาวรสำหรับบอท
      await ctx.getOrCreatePhotoVaultChannel(targetGuild);
      console.log(`[STARTUP] 🧹 กำลังเคลียร์ข้อความเก่าและรีเฟรชแผงปุ่มฟีเจอร์อัตโนมัติใน: ${targetGuild.name}`);
      await ctx.refreshAllChannelsAndPanels(targetGuild, { purge: true });
      await ctx.purgeResolvedNotificationMessages(targetGuild);
    }
  } catch (err) {
    console.warn('[STARTUP] Auto-refresh channels notice:', err.message);
  }

  // ระบบ Keep-Alive Ping ตรวจสอบสถานะ Supabase ทุก 3 วัน (เงียบๆ ไม่รก Terminal)
  const pingTimer = setInterval(async () => {
    try {
      await supabase.from('members').select('id').limit(1);
    } catch (e) {}
  }, 1000 * 60 * 60 * 24 * 3);
  if (pingTimer.unref) pingTimer.unref();

  // 📸 Crop completion is event-driven via POST /api/discord/crop-completed & web POST /api/crop/submit

  // ⏰ ระบบแจ้งเตือนเวรประจำวันอัตโนมัติ (Daily Duty Reminder) เวลา 06:30 น. (เวลาไทย UTC+7)
  let lastReminderDate = '';
  const reminderTimer = setInterval(async () => {
    try {
      const now = new Date();
      const bkkParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(now).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});

      const hours = parseInt(bkkParts.hour, 10);
      const minutes = parseInt(bkkParts.minute, 10);
      const todayKey = `${bkkParts.year}-${bkkParts.month}-${bkkParts.day}`;

      if (hours === 6 && minutes >= 30 && lastReminderDate !== todayKey) {
        lastReminderDate = todayKey;
        const targetGuild = client.guilds.cache.get(process.env.GUILD_ID) || client.guilds.cache.first();
        if (targetGuild) {
          console.log(`[SCHEDULE] ⏰ เริ่มส่งข้อความแจ้งเตือนเวรประจำวันอัตโนมัติ (${todayKey}) [เวลาไทย: ${bkkParts.hour}:${bkkParts.minute}]`);
          await ctx.sendDailyDutyReminders(targetGuild, { dryRun: false });
        }
      }
    } catch (e) {
      console.warn('[SCHEDULE] Daily reminder error:', e.message);
    }
  }, 60 * 1000);
  if (reminderTimer.unref) reminderTimer.unref();
});

// Message listener
registerMessageCreateHandler(ctx);

// Unified interaction router with ephemeral auto-delete & web-handoff exemption
const INTERACTION_HANDLERS = [
  handleSlashCommands,
  handleAttendanceDispatchAdmin,
  handleLostFoundInteractions,
  handleVerifyInteractions,
  handleLeaveAndPatrolInteractions,
  handleProfileEditAndDutyInteractions,
  handleLeadershipAndCasesInteractions
];

client.on('interactionCreate', async (interaction) => {
  if (!checkRateLimit(interaction)) return;

  const EPHEMERAL_TTL_MS = 2 * 60 * 1000;
  let isEphemeralSession = false;
  let isWebHandoffSession = false;
  let autoDeleteTimer = null;

  const hasWebHandoffLink = (opts) => {
    if (!opts || typeof opts !== 'object') return false;
    if (opts.keepAlive) return true;
    if (!Array.isArray(opts.components)) return false;
    return opts.components.some(row => {
      const comps = row?.components || row?.data?.components || [];
      return comps.some(c => (c?.style ?? c?.data?.style) === ButtonStyle.Link);
    });
  };

  const scheduleAutoDelete = (opts) => {
    if (hasWebHandoffLink(opts)) isWebHandoffSession = true;
    if (isWebHandoffSession) {
      if (autoDeleteTimer) { clearTimeout(autoDeleteTimer); autoDeleteTimer = null; }
      return;
    }
    if (autoDeleteTimer) clearTimeout(autoDeleteTimer);
    autoDeleteTimer = setTimeout(() => {
      interaction.deleteReply().catch(() => {});
    }, EPHEMERAL_TTL_MS);
  };

  const sanitizeEphemeralOptions = (opts) => {
    if (!opts || typeof opts === 'string') return opts;
    if (typeof opts === 'object') {
      if (hasWebHandoffLink(opts)) isWebHandoffSession = true;
      if (opts.ephemeral) {
        isEphemeralSession = true;
        delete opts.ephemeral;
        opts.flags = (opts.flags || 0) | MessageFlags.Ephemeral;
      } else if (opts.flags && (opts.flags & MessageFlags.Ephemeral)) {
        isEphemeralSession = true;
      }
    }
    return opts;
  };

  const origReply = interaction.reply ? interaction.reply.bind(interaction) : null;
  if (origReply) {
    interaction.reply = async function(opts) {
      const sanitized = sanitizeEphemeralOptions(opts);
      const res = await origReply(sanitized);
      if (isEphemeralSession) scheduleAutoDelete(sanitized);
      return res;
    };
  }
  if (interaction.deferReply) {
    const origDefer = interaction.deferReply.bind(interaction);
    interaction.deferReply = async function(opts) {
      const sanitized = sanitizeEphemeralOptions(opts);
      const res = await origDefer(sanitized);
      if (isEphemeralSession) scheduleAutoDelete(sanitized);
      return res;
    };
  }
  if (interaction.editReply) {
    const origEdit = interaction.editReply.bind(interaction);
    interaction.editReply = async function(opts) {
      const res = await origEdit(opts);
      if (isEphemeralSession) scheduleAutoDelete(opts);
      return res;
    };
  }
  if (interaction.update) {
    const origUpdate = interaction.update.bind(interaction);
    interaction.update = async function(opts) {
      const res = await origUpdate(opts);
      if (isEphemeralSession) scheduleAutoDelete(opts);
      return res;
    };
  }
  if (interaction.followUp) {
    const origFollowUp = interaction.followUp.bind(interaction);
    interaction.followUp = async function(opts) {
      const sanitized = sanitizeEphemeralOptions(opts);
      const res = await origFollowUp(sanitized);
      if (isEphemeralSession && !isWebHandoffSession && res && typeof res.delete === 'function') {
        setTimeout(() => res.delete().catch(() => {}), EPHEMERAL_TTL_MS);
      }
      return res;
    };
  }

  try {
    for (const handler of INTERACTION_HANDLERS) {
      const result = await handler(interaction, ctx);
      if (result !== UNHANDLED) return;
    }
  } catch (error) {
    if (error.code === 10062 || error.code === 40060) {
      console.warn(`[Interaction Ignored] Discord interaction expired or acknowledged: code=${error.code} (${error.message})`);
      return;
    }
    console.error('Interaction error:', error);
    try {
      const errMsg = error?.message || 'ดำเนินการไม่สำเร็จ';
      if (interaction.deferred) {
        await interaction.editReply({ content: `⚠️ ข้อผิดพลาด: ${errMsg}` }).catch(() => {});
      } else if (!interaction.replied) {
        await interaction.reply({ content: `⚠️ ข้อผิดพลาด: ${errMsg}`, ephemeral: true }).catch(() => {});
      }
    } catch (e) {}
  }
});

// Lightweight Render HTTP health & utility server
const { createBotHttpServer } = require('./http/botServer');
const server = createBotHttpServer(ctx);
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') server.listen(0, () => {});
});

if (require.main === module) {
  server.listen(PORT, () => {
    const renderUrl = process.env.RENDER_EXTERNAL_URL;
    if (renderUrl) {
      const pingRender = setInterval(() => {
        fetch(`${renderUrl}/health`).catch(() => {});
      }, 1000 * 60 * 10);
      if (pingRender.unref) pingRender.unref();
    }
  });

  client.login(process.env.DISCORD_TOKEN).catch((err) => {
    if (err.message && err.message.includes('disallowed intents')) {
      console.log('\n[SARAWAT-BOT] ⚠️ ยังไม่ได้เปิดสวิตช์ Privileged Gateway Intents');
      console.log('กรุณาไปที่ https://discord.com/developers/applications/' + process.env.CLIENT_ID + '/bot');
      console.log('แล้วเปิดสวิตช์: Presence Intent, Server Members Intent, Message Content Intent\n');
    } else {
      console.error('[SARAWAT-BOT] Error:', err.message);
    }
  });
}

module.exports = {
  client,
  slashCommands,
  executeDDay: ctx.executeDDay,
  executeKillFile: ctx.executeKillFile,
  executeDemoteLeader: ctx.executeDemoteLeader,
  executeDismissMember: ctx.executeDismissMember,
  refreshAllChannelsAndPanels: ctx.refreshAllChannelsAndPanels,
  getThaiDayOfWeek: ctx.getThaiDayOfWeek,
  getTodayDutyCodes: ctx.getTodayDutyCodes,
  sendDailyDutyReminders: ctx.sendDailyDutyReminders,
  runSystemDiagnostics: ctx.runSystemDiagnostics,
  purgeChannelMessages: ctx.purgeChannelMessages,
  findChannel: ctx.findChannel,
  sendInspectorServicePanel: ctx.sendInspectorServicePanel,
  sendVerifyPanel: ctx.sendVerifyPanel,
  sendPhotoPanel: ctx.sendPhotoPanel,
  sendAppointPanel: ctx.sendAppointPanel,
  syncAllMemberRoles: ctx.syncAllMemberRoles,
  resolveDutyDayForAppoint: ctx.resolveDutyDayForAppoint,
  getDutyRoles: ctx.getDutyRoles,
  getNextAvailableDutyId: ctx.getNextAvailableDutyId,
  getShiftLabel: ctx.getShiftLabel,
  getDayName: ctx.getDayName,
  cleanGradeClass: ctx.cleanGradeClass,
  cleanFullName: ctx.cleanFullName,
  pendingPhotoUploads,
  pendingPhotoConfirmations,
  activeServicePhotoSessions,
  pendingLostReports,
  getUploadDir: ctx.getUploadDir,
  getWebDashboardUrl: ctx.getWebDashboardUrl,
  buildBotServiceAuthHeaders: ctx.buildBotServiceAuthHeaders,
  buildBodycamUploadUrl: ctx.buildBodycamUploadUrl,
  buildPaginatedMemberSelectComponents: ctx.buildPaginatedMemberSelectComponents,
  getOrCreateLogChannel: ctx.getOrCreateLogChannel,
  sendBotActionLog: ctx.sendBotActionLog,
  broadcastConsolidatedShiftLeaveCard: ctx.broadcastConsolidatedShiftLeaveCard,
  getCurrentQuarterAndYear: sharedCore.getCurrentQuarterAndYear,
  getAcademicPeriod: ctx.getAcademicPeriod,
  updateAcademicPeriod: ctx.updateAcademicPeriod,
  ensureInspectorChannelAccess: ctx.ensureInspectorChannelAccess,
  syncAllMediaToGoogleDrive: ctx.syncAllMediaToGoogleDrive,
  buildPrivateReviewCard: ctx.buildPrivateReviewCard,
  buildRegistrationEditModal: ctx.buildRegistrationEditModal,
  pendingPromptMessages,
  deleteRegistrationPromptMessage: ctx.deleteRegistrationPromptMessage,
  getMemberSortKey: ctx.getMemberSortKey,
  sortMembersByGradeRoomNumber: ctx.sortMembersByGradeRoomNumber,
  generateAttendanceSheetHTML: ctx.generateAttendanceSheetHTML,
  DATA_CATEGORIES: ctx.DATA_CATEGORIES,
  getCategoryCount: ctx.getCategoryCount,
  executeDeleteCategory: ctx.executeDeleteCategory,
  buildDataManagerPanelEmbed: ctx.buildDataManagerPanelEmbed,
  buildDataManagerComponents: ctx.buildDataManagerComponents,
  buildDataManagerConfirmEmbed: ctx.buildDataManagerConfirmEmbed,
  buildDataManagerConfirmButtons: ctx.buildDataManagerConfirmButtons,
  purgeAttendanceLocalDb: ctx.purgeAttendanceLocalDb,
  purgeCasesLocalCache: ctx.purgeCasesLocalCache,
  logError,
  logWarn
};
