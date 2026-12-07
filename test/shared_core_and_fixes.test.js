'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const BOT_ROOT = path.join(__dirname, '..');
const BOT_SHARED_PATH = path.join(BOT_ROOT, 'lib', 'shared_core.js');
const WEB_SHARED_PATH = path.join(BOT_ROOT, '..', 'web', 'lib', 'shared_core.js');

test('M1: bot/lib/shared_core.js exists and matches web/lib/shared_core.js', () => {
  assert.ok(fs.existsSync(BOT_SHARED_PATH), 'bot/lib/shared_core.js must exist');
  if (fs.existsSync(WEB_SHARED_PATH)) {
    const botCode = fs.readFileSync(BOT_SHARED_PATH, 'utf8').replace(/\r\n/g, '\n');
    const webCode = fs.readFileSync(WEB_SHARED_PATH, 'utf8').replace(/\r\n/g, '\n');
    assert.equal(botCode, webCode, 'bot/lib/shared_core.js and web/lib/shared_core.js must match');
  }
});

test('M1: shared_core academic & duty helpers work accurately', () => {
  const core = require(BOT_SHARED_PATH);
  assert.equal(core.canonicalDutyDay('Ts'), 'Th');
  assert.equal(core.canonicalDutyDay('TsS'), 'ThS');
  assert.deepEqual(core.expandDutyDayAliases(['Th']).sort(), ['Th', 'Ts'].sort());
  assert.deepEqual(core.expandDutyDayAliases(['ThS']).sort(), ['TSS', 'ThS', 'TsS'].sort());
  assert.equal(core.canonicalDutyId('th3'), 'Th3');

  const q3 = core.getCurrentQuarterAndYear(new Date('2026-06-15T05:00:00Z'));
  assert.equal(q3.quarter, 3);
  assert.equal(q3.semester, 1);
  assert.equal(q3.academicYear, 2026 + 543);
});

function readAllBotSources() {
  const files = [path.join(BOT_ROOT, 'bot.js')];
  for (const dir of ['lib', 'sheets', 'http', 'handlers', 'services']) {
    const full = path.join(BOT_ROOT, dir);
    if (!fs.existsSync(full)) continue;
    for (const f of fs.readdirSync(full)) {
      if (f.endsWith('.js')) files.push(path.join(full, f));
    }
  }
  return files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
}

test('M1: bot/bot.js fixes ROLE_IDS.DAY_S, token exp seconds, WEBHOOK_SECRET guards, and GUILD_ID', () => {
  const entryCode = fs.readFileSync(path.join(BOT_ROOT, 'bot.js'), 'utf8');
  const botCode = readAllBotSources();
  assert.ok(entryCode.includes("require('./lib/shared_core')"), 'bot.js must import ./lib/shared_core');
  assert.equal(botCode.includes('ROLE_IDS.DAY_S'), false, 'bot modules must not reference undefined ROLE_IDS.DAY_S');
  assert.equal(botCode.includes('exp: Date.now() + 60 * 60 * 1000'), false, 'bot modules must emit exp in seconds, not milliseconds');
  assert.equal(/\.guilds\.cache\.get\(GUILD_ID\)/.test(botCode), false, 'bot modules must not reference undeclared bare GUILD_ID');

  const handoverIdx = botCode.indexOf("parsedUrl.pathname === '/api/discord/announce-handover'");
  assert.notEqual(handoverIdx, -1, 'announce-handover endpoint must exist');
  const handoverSlice = botCode.slice(handoverIdx, handoverIdx + 600);
  assert.ok(handoverSlice.includes('x-api-key') || handoverSlice.includes('WEBHOOK_SECRET'), 'announce-handover must verify WEBHOOK_SECRET');

  const claimIdx = botCode.indexOf("parsedUrl.pathname === '/api/lost-found/claims'");
  assert.notEqual(claimIdx, -1, 'lost-found/claims endpoint must exist');
  const claimSlice = botCode.slice(claimIdx, claimIdx + 600);
  assert.ok(claimSlice.includes('x-api-key') || claimSlice.includes('WEBHOOK_SECRET'), 'lost-found/claims must verify WEBHOOK_SECRET');
});

test('M1: bot/services/gdrive_service.js removes hardcoded personal Windows path', () => {
  const gdriveCode = fs.readFileSync(path.join(BOT_ROOT, 'services', 'gdrive_service.js'), 'utf8');
  assert.equal(gdriveCode.includes('C:\\\\Users\\\\NAMNUAH'), false, 'bot gdrive_service must not contain hardcoded Windows Downloads path');
  assert.equal(gdriveCode.includes('C:/Users/NAMNUAH'), false);
});

test('M3: buildPaginatedMemberSelectComponents supports >25 members with page navigation', () => {
  const { buildPaginatedMemberSelectComponents, buildBodycamUploadUrl } = require('../bot.js');
  const members = Array.from({ length: 38 }, (_, i) => ({ id: `m-${i + 1}`, duty_id: `M${i + 1}` }));

  const page0 = buildPaginatedMemberSelectComponents({
    members,
    page: 0,
    customId: 'test_select',
    placeholder: 'เลือกสารวัตร',
    pageCustomIdPrefix: 'btn_page_test',
    formatOption: (m) => ({ label: m.duty_id, value: m.id })
  });
  assert.equal(page0.length, 2, 'Should emit select menu row + pagination button row when >25');
  assert.equal(page0[0].components[0].options.length, 25);

  const page1 = buildPaginatedMemberSelectComponents({
    members,
    page: 1,
    customId: 'test_select',
    placeholder: 'เลือกสารวัตร',
    pageCustomIdPrefix: 'btn_page_test',
    formatOption: (m) => ({ label: m.duty_id, value: m.id })
  });
  assert.equal(page1[0].components[0].options.length, 13, 'Second page should hold remaining 13 members');

  const url = buildBodycamUploadUrl({ caseId: 'CASE-999', channelId: '12345', discordId: '98765' });
  assert.ok(url.includes('/bodycam-upload?caseId=CASE-999') && url.includes('&auth='), 'Bodycam URL must carry signed auth token');
  assert.equal(url.includes('sarawat-pranarai-web.onrender.com'), false, 'Must use canonical sarawat-promax URL');
});

test('M3: bot/bot.js exempts web-handoff Link ephemerals from 120s auto-delete', () => {
  const entryCode = fs.readFileSync(path.join(BOT_ROOT, 'bot.js'), 'utf8');
  const allCode = readAllBotSources();
  assert.ok(entryCode.includes('hasWebHandoffLink') && entryCode.includes('isWebHandoffSession'));
  assert.equal(allCode.includes('sarawat-pranarai-web.onrender.com'), false, 'Removed obsolete web domain references');
});

test('M4: bot/bot.js is modularized, wires stateStore PersistentMaps, and drops 5s polling', () => {
  const entryCode = fs.readFileSync(path.join(BOT_ROOT, 'bot.js'), 'utf8');
  const entryLines = entryCode.split('\n').length;
  assert.ok(entryLines < 600, `Expected slim bot/bot.js < 600 lines, got ${entryLines}`);
  for (const rel of [
    'lib/helpers.js',
    'lib/channels.js',
    'lib/adminOps.js',
    'lib/lostFoundDrafts.js',
    'lib/patrolHelpers.js',
    'sheets/attendanceHtml.js',
    'http/botServer.js',
    'handlers/commands.js',
    'handlers/messageCreate.js',
    'handlers/attendanceDispatchAdmin.js',
    'handlers/lostFound.js',
    'handlers/verify.js',
    'handlers/leaveAndPatrol.js',
    'handlers/profileEditAndDuty.js',
    'handlers/leadershipAndCases.js'
  ]) {
    assert.ok(fs.existsSync(path.join(BOT_ROOT, rel)), `Expected module bot/${rel}`);
  }
  assert.ok(entryCode.includes('createPersistentMap') && entryCode.includes('hydrateIntoMaps'), 'bot.js must wire stateStore PersistentMaps & hydrateIntoMaps');
  assert.equal(entryCode.includes('cropReconcileTimer'), false, 'cropReconcileTimer 5s Supabase polling must be removed');
  const httpCode = fs.readFileSync(path.join(BOT_ROOT, 'http', 'botServer.js'), 'utf8');
  assert.ok(httpCode.includes('/api/discord/crop-completed'), 'botServer must expose event-driven crop-completed webhook');
  const stateStore = require('../services/stateStore');
  const pmap = stateStore.createPersistentMap('testNs');
  assert.ok(pmap instanceof Map, 'PersistentMap must inherit Map');
  pmap.set('k1', { ok: true });
  assert.deepEqual(pmap.get('k1'), { ok: true });
  pmap.delete('k1');
  assert.equal(pmap.has('k1'), false);
});

test('bot verify handler preserves ACTIVE status and duty_id when pre-added web member links Discord', () => {
  const verifyCode = fs.readFileSync(path.join(BOT_ROOT, 'handlers', 'verify.js'), 'utf8');
  assert.ok(verifyCode.includes('linkPreActivatedMemberToDiscord'), 'verify.js must handle linking pre-activated ACTIVE members without resetting to PENDING_APPROVAL');
  const approveSlice = verifyCode.slice(verifyCode.indexOf('const isTeacher = member.role ==='), verifyCode.indexOf('const isTeacher = member.role ===') + 400);
  assert.ok(approveSlice.includes('member.duty_id'), 'Approval fallback must also preserve existing duty_id if already assigned');
});

test('Regression: bot.js uses ctx.* for lifecycle helpers and handlers import crypto', () => {
  const botEntry = fs.readFileSync(path.join(BOT_ROOT, 'bot.js'), 'utf8');
  for (const fn of [
    'getOrCreatePhotoVaultChannel',
    'refreshAllChannelsAndPanels',
    'purgeResolvedNotificationMessages',
    'sendDailyDutyReminders'
  ]) {
    assert.ok(botEntry.includes(`ctx.${fn}(`), `bot.js must invoke ctx.${fn}(...)`);
    assert.equal(botEntry.includes(`await ${fn}(`), false, `bot.js must not call bare undeclared ${fn}(...)`);
  }

  for (const rel of [
    'handlers/messageCreate.js',
    'handlers/profileEditAndDuty.js',
    'handlers/verify.js'
  ]) {
    const code = fs.readFileSync(path.join(BOT_ROOT, rel), 'utf8');
    assert.ok(code.includes("require('crypto')"), `${rel} must import crypto`);
  }
});
