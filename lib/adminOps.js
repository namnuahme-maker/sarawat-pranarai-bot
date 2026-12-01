const fs = require('fs');
const path = require('path');

function createAdminOps(ctx) {
  const { client, supabase, botRoot } = ctx;
  const {
    getSettings,
    getWebDashboardUrl,
    buildBotServiceAuthHeaders,
    buildPaginatedMemberSelectComponents,
    getDayName,
    findChannel,
    sendLostFoundGuidePanel,
    sendVerifyPanel,
    sendPhotoPanel,
    sendInspectorServicePanel,
    sendAppointPanel,
    purgeChannelMessages,
    sendBotActionLog,
    APPROVAL_CHANNEL_ID,
    PHOTO_CHANNEL_ID,
    ATTENDANCE_CHANNEL_ID
  } = ctx;
  const {
    pendingPhotoUploads,
    pendingPhotoConfirmations,
    activeServicePhotoSessions,
    pendingPromptMessages,
    pendingLostReports,
    inspectionDrafts
  } = ctx.maps;
  const {
    ChannelType,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    UserSelectMenuBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    EmbedBuilder,
    AttachmentBuilder,
    PermissionsBitField,
    MessageFlags
  } = ctx.Discord;
  const {
    canonicalDutyDay,
    baseDutyDay,
    expandDutyDayAliases,
    canonicalShiftCode,
    canonicalDutyId,
    expandShiftCodeAliases,
    signAuthToken,
    verifyAuthToken,
    sharedGetWebDashboardUrl,
    ROLE_IDS,
    getCurrentQuarterAndYear
  } = ctx.sharedCore;

async function executeDDay(guild, executorUser) {
  const result = {
    deletedMembers: 0,
    deletedLeaves: 0,
    deletedCases: 0,
    wipedMembers: 0,
    resetChannels: 0
  };

  // 1. Wipe Database (leave_requests -> cases -> members)
  try {
    const { count: cLeaves } = await supabase.from('leave_requests').select('*', { count: 'exact', head: true });
    result.deletedLeaves = cLeaves || 0;
    await supabase.from('leave_requests').delete().gte('created_at', '1970-01-01');

    const { count: cCases } = await supabase.from('cases').select('*', { count: 'exact', head: true });
    result.deletedCases = cCases || 0;
    await supabase.from('cases').delete().gte('created_at', '1970-01-01');

    const { count: cMembers } = await supabase.from('members').select('*', { count: 'exact', head: true });
    result.deletedMembers = cMembers || 0;
    await supabase.from('members').delete().gte('created_at', '1970-01-01');
  } catch (err) {
    console.error('[D-DAY] Database wipe error:', err.message);
  }

  // 2. Strip Discord Roles & Reset Nicknames
  if (guild) {
    try {
      const allMembers = await guild.members.fetch().catch(() => null);
      if (allMembers) {
        const rolesToWipe = [
          ROLE_IDS.VERIFIED,
          ROLE_IDS.PRESIDENT,
          ROLE_IDS.VICE_PRESIDENT,
          ...Object.values(ROLE_IDS.DAYS || {}),
          ...Object.values(ROLE_IDS.HEADS || {}),
          ...Object.values(ROLE_IDS.DEPUTIES || {})
        ].filter(Boolean);

        for (const gm of allMembers.values()) {
          if (gm.user.bot) continue;
          let hasRole = false;
          for (const rid of rolesToWipe) {
            if (gm.roles.cache.has(rid)) {
              hasRole = true;
              break;
            }
          }

          if (hasRole) {
            await gm.roles.remove(rolesToWipe).catch(() => {});
            if (ROLE_IDS.UNVERIFIED && !gm.permissions.has(PermissionsBitField.Flags.Administrator)) {
              await gm.roles.add(ROLE_IDS.UNVERIFIED).catch(() => {});
            }
            if (gm.nickname && gm.nickname.startsWith('[')) {
              await gm.setNickname(null).catch(() => {});
            }
            result.wipedMembers++;
          }
        }
      }
    } catch (err) {
      console.warn('[D-DAY] Role wipe error:', err.message);
    }

    // 3. Reset Channels & Reinstall Clean Panels
    try {
      let chVerify = findChannel(guild, '🛡️│ลงทะเบียนสารวัตรใหม่') ||
        findChannel(guild, '🛡️│ยืนยันตัวตน') ||
        guild.channels.cache.find(c => c.name.includes('ลงทะเบียน') || c.name.includes('ยืนยันตัวตน'));

      if (chVerify && chVerify.name && (chVerify.name.includes('ยืนยันตัวตน') && !chVerify.name.includes('ลงทะเบียนสารวัตรใหม่'))) {
        await chVerify.setName('🛡️│ลงทะเบียนสารวัตรใหม่').catch(() => {});
      }

      if (chVerify) {
        await chVerify.permissionOverwrites.edit(guild.roles.everyone, {
          ViewChannel: true,
          SendMessages: true,
          AttachFiles: true,
          ReadMessageHistory: true
        }).catch(() => {});
      }

      const chPhoto = findChannel(guild, process.env.PHOTO_CHANNEL_ID) ||
        guild.channels.cache.find(c => c.name.includes('อัปโหลดรูปโปรไฟล์') || c.name.includes('อัปโหลดรูป'));
      if (chPhoto) {
        await chPhoto.delete('รวมช่องเข้ากับห้อง #🛡️│ลงทะเบียนสารวัตรใหม่').catch(() => {});
      }
      const chAttendance = findChannel(guild, process.env.ATTENDANCE_CHANNEL_ID) ||
        findChannel(guild, '📑│เช็คชื่อ') ||
        findChannel(guild, 'เช็คชื่อ');
      if (chAttendance) {
        await chAttendance.delete('ลบช่องเช็คชื่อตามคำสั่งผู้ใช้งาน').catch(() => {});
      }
      const chApproval = findChannel(guild, process.env.APPROVAL_CHANNEL_ID) || guild.channels.cache.find(c => c.name.includes('อนุมัติสมาชิก'));
      const chAllInOne = findChannel(guild, '👑│ผู้นำ-all-in-one') || findChannel(guild, '👑│ห้องประชุมหัวหน้า');
      const chAnnounce = findChannel(guild, '📢│ประกาศและมอบหมายงาน') ||
        findChannel(guild, '💬│แค่พูดคุย') ||
        findChannel(guild, 'แค่พูดคุย') ||
        findChannel(guild, '💬│พูดคุยหลัก');

      if (chVerify) {
        await purgeChannelMessages(chVerify);
        await sendVerifyPanel(chVerify);
        result.resetChannels++;
      }

      // ยกเลิกช่องเช็คชื่อ

      if (chApproval) {
        await purgeChannelMessages(chApproval);
        result.resetChannels++;
      }

      if (chAllInOne) {
        await purgeChannelMessages(chAllInOne);
        await sendAppointPanel(chAllInOne);
        result.resetChannels++;
      }

      // Purge day channels & incidents
      const dayChannelKeywords = ['เวรพิเศษ', 'เวรวันจันทร์', 'เวรวันอังคาร', 'เวรวันพุธ', 'เวรวันพฤหัสบดี', 'เวรวันศุกร์', 'แจ้งเหตุใหม่', 'ติดตามและปิดคดี'];
      for (const kw of dayChannelKeywords) {
        const ch = guild.channels.cache.find(c => c.name.includes(kw));
        if (ch) {
          await purgeChannelMessages(ch);
          result.resetChannels++;
        }
      }

      // Post Announcement
      if (chAnnounce) {
        const sem = getSettings().current_semester;
        const announceEmbed = new EmbedBuilder()
          .setTitle('🚨 ประกาศ: ปฏิบัติการ D-DAY รีเซ็ตระบบสู่จุดเริ่มต้นเสร็จสิ้น')
          .setDescription(
            `ศูนย์บัญชาการสารวัตรนักเรียน โรงเรียนพระนารายณ์ ได้ดำเนินการ **D-DAY RESET** เรียบร้อยแล้ว\n\n` +
            `• 🔄 **สถานะระบบ:** รีเซ็ตสู่จุดเริ่มต้น (0 คน) รหัสเวรเริ่มต้นนับ 1 ใหม่ (M1, T1, Th1, ...)\n` +
            `• 🎓 **ภาคเรียน:** ${sem}\n` +
            `• 🛡️ **การลงทะเบียน:** ขอให้สารวัตรนักเรียนทุกท่านลงทะเบียนยืนยันตัวตนใหม่ที่ห้อง ${chVerify ? `<#${chVerify.id}>` : '`🛡️│ยืนยันตัวตน`'}\n` +
            `• 📸 **การทำบัตร:** เมื่อผ่านการอนุมัติแล้ว ให้อัปโหลดรูปหน้าตรงที่ห้อง ${chPhoto ? `<#${chPhoto.id}>` : '`📸│อัปโหลดรูปโปรไฟล์-ทำบัตร`'}\n\n` +
            `*โดย: <@${executorUser?.id || 'Admin'}>*`
          )
          .setColor('#ED4245')
          .setFooter({ text: 'ฝ่ายบริหารงานสารวัตรนักเรียน โรงเรียนพระนารายณ์' })
          .setTimestamp();

        await chAnnounce.send({ embeds: [announceEmbed] }).catch(() => {});
      }
    } catch (err) {
      console.warn('[D-DAY] Channel reset error:', err.message);
    }
  }

  return result;
}

/**
 * 🗑️ ลบข้อมูลสิ่งของและคำร้องที่มีอยู่ในระบบของหายทั้งหมด เริ่มใหม่แต่ 0 (/killfile)
 */
async function executeKillFile(guild, executorUser) {
  const result = {
    deletedItems: 0,
    deletedClaims: 0,
    resetChannels: 0
  };

  // 1. ลบข้อมูลจาก Supabase PostgreSQL Database
  try {
    const { count: cItems } = await supabase.from('lost_items').select('*', { count: 'exact', head: true });
    result.deletedItems = cItems || 0;
    await supabase.from('lost_items').delete().gte('created_at', '1970-01-01');

    const { count: cClaims } = await supabase.from('lost_claims').select('*', { count: 'exact', head: true });
    result.deletedClaims = cClaims || 0;
    await supabase.from('lost_claims').delete().gte('created_at', '1970-01-01');
  } catch (err) {
    console.error('[KILLFILE] Supabase wipe error:', err.message);
  }

  // 2. ล้างข้อมูลใน Local Cache (web/lost_items_cache.json)
  try {
    const possibleCachePaths = [
      path.join(botRoot, '..', 'web', 'lost_items_cache.json'),
      path.join(botRoot, 'lost_items_cache.json'),
      path.join(process.cwd(), 'web', 'lost_items_cache.json'),
      path.join(process.cwd(), 'lost_items_cache.json')
    ];
    for (const targetPath of possibleCachePaths) {
      if (fs.existsSync(targetPath)) {
        let cacheData = {};
        try { cacheData = JSON.parse(fs.readFileSync(targetPath, 'utf8')); } catch (e) {}
        const cItemsCount = (cacheData.items || []).length;
        const cClaimsCount = (cacheData.claims || []).length;
        result.deletedItems = Math.max(result.deletedItems, cItemsCount);
        result.deletedClaims = Math.max(result.deletedClaims, cClaimsCount);
        cacheData.items = [];
        cacheData.claims = [];
        fs.writeFileSync(targetPath, JSON.stringify(cacheData, null, 2), 'utf8');
      }
    }
  } catch (err) {
    console.error('[KILLFILE] Cache wipe error:', err.message);
  }

  // 3. แจ้ง Web Backend API ให้เคลียร์แคชและรูปสำรอง
  try {
    const webUrls = [...new Set([getWebDashboardUrl(), 'https://sarawat-promax.onrender.com', 'http://localhost:10001'].filter(Boolean))];
    for (const u of webUrls) {
      try {
        await fetch(`${u.replace(/\/$/, '')}/api/lost-found/killfile`, {
          method: 'POST',
          headers: buildBotServiceAuthHeaders(),
          body: JSON.stringify({ triggered_by: executorUser?.tag || 'Admin' })
        });
      } catch (e) {}
    }
  } catch (e) {}

  // 4. ล้างข้อความเก่าและติดตั้งแผงคู่มือใหม่ในห้อง 📦│แจ้งพบของหาย
  if (guild) {
    try {
      const chLostFound = findChannel(guild, '📦│แจ้งพบของหาย') ||
        findChannel(guild, 'แจ้งพบของหาย') ||
        guild.channels.cache.find(c => c.name.includes('ของหาย'));

      if (chLostFound) {
        await purgeChannelMessages(chLostFound, 100);
        await sendLostFoundGuidePanel(chLostFound);
        result.resetChannels++;
      }
    } catch (err) {
      console.warn('[KILLFILE] Channel reset error:', err.message);
    }
  }

  console.log(`[KILLFILE] 🗑️ ล้างระบบของหายสำเร็จโดย ${executorUser?.tag || 'Admin'}: สิ่งของ ${result.deletedItems} ชิ้น, คำร้อง ${result.deletedClaims} รายการ`);
  return result;
}

/**
 * 🚨 ล้างข้อมูลปฏิบัติการทั้งหมด (คดี, คำขอ, ของหาย, การลงเวลา) ยกเว้นข้อมูลสมาชิก (/purge-system-data)
 */
async function executePurgeSystemData(guild, executorUser) {
  const result = {
    deletedCases: 0,
    deletedLeaves: 0,
    deletedLostItems: 0,
    deletedLostClaims: 0,
    deletedAttendance: 0
  };

  // 1. ลบคดีและเรื่องร้องเรียน (cases)
  try {
    const { count } = await supabase.from('cases').select('*', { count: 'exact', head: true });
    result.deletedCases = count || 0;
    await supabase.from('cases').delete().gte('created_at', '1970-01-01');
  } catch (err) {
    console.error('[PURGE] Cases wipe error:', err.message);
  }

  // 2. ลบคำขอลาเวรและการออกตรวจ (leave_requests)
  try {
    const { count } = await supabase.from('leave_requests').select('*', { count: 'exact', head: true });
    result.deletedLeaves = count || 0;
    await supabase.from('leave_requests').delete().gte('created_at', '1970-01-01');
  } catch (err) {
    console.error('[PURGE] Leaves wipe error:', err.message);
  }

  // 3. ลบคลังของหายและคำร้อง (lost_items, lost_claims)
  try {
    const { count: cItems } = await supabase.from('lost_items').select('*', { count: 'exact', head: true });
    result.deletedLostItems = cItems || 0;
    await supabase.from('lost_items').delete().gte('created_at', '1970-01-01');

    const { count: cClaims } = await supabase.from('lost_claims').select('*', { count: 'exact', head: true });
    result.deletedLostClaims = cClaims || 0;
    await supabase.from('lost_claims').delete().gte('created_at', '1970-01-01');
  } catch (err) {
    console.error('[PURGE] Lost & Found wipe error:', err.message);
  }

  // 4. ลบการลงเวลาเวร (attendance_records)
  try {
    const { count } = await supabase.from('attendance_records').select('*', { count: 'exact', head: true });
    result.deletedAttendance = count || 0;
    await supabase.from('attendance_records').delete().gte('created_at', '1970-01-01');
  } catch (err) {
    console.error('[PURGE] Attendance wipe error:', err.message);
  }

  // 5. ล้างข้อมูลใน Local Cache ของระบบของหาย
  try {
    const possibleCachePaths = [
      path.join(botRoot, '..', 'web', 'lost_items_cache.json'),
      path.join(botRoot, 'lost_items_cache.json'),
      path.join(process.cwd(), 'web', 'lost_items_cache.json'),
      path.join(process.cwd(), 'lost_items_cache.json')
    ];
    for (const targetPath of possibleCachePaths) {
      if (fs.existsSync(targetPath)) {
        let cacheData = {};
        try { cacheData = JSON.parse(fs.readFileSync(targetPath, 'utf8')); } catch (e) {}
        cacheData.items = [];
        cacheData.claims = [];
        fs.writeFileSync(targetPath, JSON.stringify(cacheData, null, 2), 'utf8');
      }
    }
  } catch (err) {
    console.error('[PURGE] Cache wipe error:', err.message);
  }

  console.log(`[PURGE] 🚨 ล้างข้อมูลระบบสำเร็จโดย ${executorUser?.tag || 'Admin'}: คดี ${result.deletedCases}, การลา/คำขอ ${result.deletedLeaves}, ของหาย ${result.deletedLostItems}, คำร้อง ${result.deletedLostClaims}, การลงเวลา ${result.deletedAttendance}`);
  return result;
}

// ==========================================================
// 🗑️ DATA MANAGER: เลือกลบข้อมูลระบบแยกตามหมวดหมู่ (/data-manager)
// ==========================================================
const DATA_CATEGORIES = {
  leaves: {
    id: 'leaves',
    title: 'ข้อมูลการลาเวร (Leave Requests)',
    table: 'leave_requests',
    emoji: '📝',
    description: 'คำขอลาเวรปฏิบัติหน้าที่ทั้งหมด'
  },
  att_present: {
    id: 'att_present',
    title: 'ข้อมูลการมาเวรตรงเวลา (Present Attendance)',
    table: 'attendance_records',
    status: 'PRESENT',
    emoji: '🟢',
    description: 'ประวัติการเช็คชื่อมาตรงเวลา'
  },
  att_late: {
    id: 'att_late',
    title: 'ข้อมูลการมาสาย (Late Attendance)',
    table: 'attendance_records',
    status: 'LATE',
    emoji: '🟡',
    description: 'ประวัติการเช็คชื่อมาสาย'
  },
  att_absent: {
    id: 'att_absent',
    title: 'ข้อมูลการขาดเวร (Absent / Unexcused)',
    table: 'attendance_records',
    status: ['ABSENT', 'UNEXCUSED'],
    emoji: '🔴',
    description: 'ประวัติการขาดเวรและไม่ลงเวลา'
  },
  att_all: {
    id: 'att_all',
    title: 'ข้อมูลการลงเวลาเวรทั้งหมด (All Attendance Records)',
    table: 'attendance_records',
    emoji: '⏱️',
    description: 'ประวัติการลงเวลาเวรทุกสถานะ (มา/สาย/ขาด)'
  },
  cases: {
    id: 'cases',
    title: 'ข้อมูลคดีและเหตุการณ์ (Cases & Incidents)',
    table: 'cases',
    emoji: '🚨',
    description: 'สารบบคดี บันทึกเหตุการณ์ และข้อร้องเรียน'
  },
  lost_found: {
    id: 'lost_found',
    title: 'ข้อมูลของหายและคำร้อง (Lost & Found)',
    table: 'lost_items',
    emoji: '📦',
    description: 'คลังสิ่งของที่พบเจอ และคำร้องขอรับของคืน'
  },
  duty_logs: {
    id: 'duty_logs',
    title: 'ข้อมูลการปฏิบัติหน้าที่ (Duty Logs)',
    table: 'duty_logs',
    emoji: '📋',
    description: 'บันทึกการตรวจเวรและสรุปการปฏิบัติหน้าที่ประจำวัน'
  }
};

function purgeAttendanceLocalDb(targetStatus) {
  const candidateFiles = [
    path.join(botRoot, '..', 'data', 'attendance_db.json'),
    path.join(botRoot, 'attendance_db.json'),
    path.join(process.cwd(), 'data', 'attendance_db.json'),
    path.join(process.cwd(), 'web', 'attendance_db.json')
  ];
  for (const f of candidateFiles) {
    if (fs.existsSync(f)) {
      try {
        const data = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (Array.isArray(data.records)) {
          if (targetStatus === 'ALL') {
            data.records = [];
          } else if (Array.isArray(targetStatus)) {
            data.records = data.records.filter(r => !targetStatus.includes(r.status));
          } else {
            data.records = data.records.filter(r => r.status !== targetStatus);
          }
          fs.writeFileSync(f, JSON.stringify(data, null, 2), 'utf8');
        }
      } catch (e) {}
    }
  }
}

function purgeCasesLocalCache() {
  const candidateFiles = [
    path.join(botRoot, '..', 'web', 'cases_cache.json'),
    path.join(botRoot, 'cases_cache.json'),
    path.join(process.cwd(), 'web', 'cases_cache.json'),
    path.join(process.cwd(), 'cases_cache.json')
  ];
  for (const f of candidateFiles) {
    if (fs.existsSync(f)) {
      try {
        fs.writeFileSync(f, JSON.stringify([], null, 2), 'utf8');
      } catch (e) {}
    }
  }
}

async function getCategoryCount(catKey) {
  const cat = DATA_CATEGORIES[catKey];
  if (!cat) return 0;

  try {
    if (catKey === 'leaves') {
      const { count } = await supabase.from('leave_requests').select('*', { count: 'exact', head: true });
      return count || 0;
    }
    if (catKey === 'att_present') {
      const { count } = await supabase.from('attendance_records').select('*', { count: 'exact', head: true }).eq('status', 'PRESENT');
      return count || 0;
    }
    if (catKey === 'att_late') {
      const { count } = await supabase.from('attendance_records').select('*', { count: 'exact', head: true }).eq('status', 'LATE');
      return count || 0;
    }
    if (catKey === 'att_absent') {
      const { count } = await supabase.from('attendance_records').select('*', { count: 'exact', head: true }).in('status', ['ABSENT', 'UNEXCUSED']);
      return count || 0;
    }
    if (catKey === 'att_all') {
      const { count } = await supabase.from('attendance_records').select('*', { count: 'exact', head: true });
      return count || 0;
    }
    if (catKey === 'cases') {
      const { count } = await supabase.from('cases').select('*', { count: 'exact', head: true });
      return count || 0;
    }
    if (catKey === 'lost_found') {
      const { count: cItems } = await supabase.from('lost_items').select('*', { count: 'exact', head: true });
      const { count: cClaims } = await supabase.from('lost_claims').select('*', { count: 'exact', head: true });
      return (cItems || 0) + (cClaims || 0);
    }
    if (catKey === 'duty_logs') {
      const { count } = await supabase.from('duty_logs').select('*', { count: 'exact', head: true });
      return count || 0;
    }
  } catch (err) {
    console.warn(`[DATA_MANAGER] Error counting ${catKey}:`, err.message);
  }
  return 0;
}

async function executeDeleteCategory(catKey, guild, executorUser) {
  const cat = DATA_CATEGORIES[catKey];
  if (!cat) throw new Error('ไม่พบหมวดหมู่ข้อมูลที่ระบุ');

  let deletedCount = 0;

  if (catKey === 'leaves') {
    const { count } = await supabase.from('leave_requests').select('*', { count: 'exact', head: true });
    deletedCount = count || 0;
    await supabase.from('leave_requests').delete().gte('created_at', '1970-01-01');
  } else if (catKey === 'att_present') {
    const { count } = await supabase.from('attendance_records').select('*', { count: 'exact', head: true }).eq('status', 'PRESENT');
    deletedCount = count || 0;
    await supabase.from('attendance_records').delete().eq('status', 'PRESENT');
    purgeAttendanceLocalDb('PRESENT');
  } else if (catKey === 'att_late') {
    const { count } = await supabase.from('attendance_records').select('*', { count: 'exact', head: true }).eq('status', 'LATE');
    deletedCount = count || 0;
    await supabase.from('attendance_records').delete().eq('status', 'LATE');
    purgeAttendanceLocalDb('LATE');
  } else if (catKey === 'att_absent') {
    const { count } = await supabase.from('attendance_records').select('*', { count: 'exact', head: true }).in('status', ['ABSENT', 'UNEXCUSED']);
    deletedCount = count || 0;
    await supabase.from('attendance_records').delete().in('status', ['ABSENT', 'UNEXCUSED']);
    purgeAttendanceLocalDb(['ABSENT', 'UNEXCUSED']);
  } else if (catKey === 'att_all') {
    const { count } = await supabase.from('attendance_records').select('*', { count: 'exact', head: true });
    deletedCount = count || 0;
    await supabase.from('attendance_records').delete().gte('created_at', '1970-01-01');
    purgeAttendanceLocalDb('ALL');
  } else if (catKey === 'cases') {
    const { count } = await supabase.from('cases').select('*', { count: 'exact', head: true });
    deletedCount = count || 0;
    await supabase.from('cases').delete().gte('created_at', '1970-01-01');
    purgeCasesLocalCache();
  } else if (catKey === 'lost_found') {
    const res = await executeKillFile(guild, executorUser);
    deletedCount = (res.deletedItems || 0) + (res.deletedClaims || 0);
  } else if (catKey === 'duty_logs') {
    const { count } = await supabase.from('duty_logs').select('*', { count: 'exact', head: true });
    deletedCount = count || 0;
    await supabase.from('duty_logs').delete().gte('created_at', '1970-01-01');
  }

  console.log(`[DATA_MANAGER] 🗑️ ลบหมวด ${catKey} (${cat.title}) จำนวน ${deletedCount} รายการ โดย ${executorUser?.tag || 'Admin'}`);
  return { deletedCount, category: cat };
}

function buildDataManagerPanelEmbed() {
  return new EmbedBuilder()
    .setTitle('🗑️ ศูนย์จัดการและเลือกลบข้อมูลระบบ (Data Management Panel)')
    .setDescription(
      `ยินดีต้อนรับสู่ศูนย์ควบคุมการลบข้อมูลระบบแบบเฉพาะเจาะจง\n` +
      `กรุณาเลือกหมวดหมู่ที่ต้องการลบจากเมนูด้านล่าง:\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `📝 **ข้อมูลการลาเวร:** คำขอลาเวรปฏิบัติหน้าที่ทั้งหมด\n` +
      `🟢 **ข้อมูลการมาเวรตรงเวลา:** ประวัติการเช็คชื่อมาตรงเวลา (PRESENT)\n` +
      `🟡 **ข้อมูลการมาสาย:** ประวัติการเช็คชื่อมาสาย (LATE)\n` +
      `🔴 **ข้อมูลการขาดเวร:** ประวัติการขาดเวร (ABSENT / UNEXCUSED)\n` +
      `⏱️ **ข้อมูลการลงเวลาเวรทั้งหมด:** ล้างประวัติเช็คชื่อทุกสถานะ\n` +
      `🚨 **ข้อมูลคดีและเหตุการณ์:** บันทึกสารบบคดีและข้อร้องเรียน\n` +
      `📦 **ข้อมูลของหายและคำร้อง:** คลังสิ่งของและคำร้องรับของ\n` +
      `📋 **ข้อมูลการปฏิบัติหน้าที่:** บันทึกการตรวจเวร (Duty Logs)\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `⚠️ **ข้อควรระวัง:** การลบจะเป็นการล้างข้อมูลทั้งหมดในหมวดที่เลือกแบบถาวร (All-time wipe)\n` +
      `ระบบจะมีหน้าต่างสรุปยอดและปุ่มยืนยันก่อนลบจริงเสมอ`
    )
    .setColor('#E74C3C')
    .setFooter({ text: 'SARAWAT SECURE DATA MANAGEMENT • เฉพาะผู้ดูแลระบบ' })
    .setTimestamp();
}

function buildDataManagerComponents() {
  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('select_data_manager_category')
    .setPlaceholder('🔽 เลือกหมวดหมู่ข้อมูลที่ต้องการลบ...')
    .addOptions([
      { label: 'ข้อมูลการลาเวร (Leave Requests)', value: 'leaves', description: 'ลบประวัติการขอลาเวรปฏิบัติหน้าที่ทั้งหมด', emoji: '📝' },
      { label: 'ข้อมูลการมาเวรตรงเวลา (Present Attendance)', value: 'att_present', description: 'ลบประวัติการมาเวรตรงเวลาทั้งหมด', emoji: '🟢' },
      { label: 'ข้อมูลการมาสาย (Late Attendance)', value: 'att_late', description: 'ลบประวัติการมาสายทั้งหมด', emoji: '🟡' },
      { label: 'ข้อมูลการขาดเวร (Absent Attendance)', value: 'att_absent', description: 'ลบประวัติการขาดเวรทั้งหมด', emoji: '🔴' },
      { label: 'ข้อมูลการลงเวลาเวรทั้งหมด (All Attendance)', value: 'att_all', description: 'ลบประวัติการลงเวลาเวรทุกสถานะทั้งหมด', emoji: '⏱️' },
      { label: 'ข้อมูลคดีและเหตุการณ์ (Cases & Incidents)', value: 'cases', description: 'ลบสารบบคดีและเรื่องร้องเรียนทั้งหมด', emoji: '🚨' },
      { label: 'ข้อมูลของหายและคำร้อง (Lost & Found)', value: 'lost_found', description: 'ลบรายการสิ่งของในคลังของหายและคำร้องทั้งหมด', emoji: '📦' },
      { label: 'ข้อมูลการปฏิบัติหน้าที่ (Duty Logs)', value: 'duty_logs', description: 'ลบบันทึกการตรวจเวรประจำวันทั้งหมด', emoji: '📋' }
    ]);

  const row1 = new ActionRowBuilder().addComponents(selectMenu);
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_datamgr_close')
      .setLabel('❌ ปิดแผงควบคุม')
      .setStyle(ButtonStyle.Secondary)
  );

  return [row1, row2];
}

function buildDataManagerConfirmEmbed(cat, count) {
  return new EmbedBuilder()
    .setTitle(`🚨 ยืนยันการล้างข้อมูล: ${cat.title}`)
    .setDescription(
      `คุณได้เลือกที่จะลบ **${cat.title}** (${cat.description})\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `📊 **จำนวนข้อมูลทั้งหมดที่จะถูกลบ:** **\`${count}\` รายการ**\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `⚠️ **คำเตือนความปลอดภัย (DESTRUCTIVE ACTION)**\n` +
      `• การกระทำนี้จะล้างข้อมูลทั้งหมดในหมวดนี้ออกจากระบบ Supabase และ Local Cache อย่างถาวร\n` +
      `• ข้อมูลสมาชิกสารวัตรและหมวดหมู่อื่นๆ จะไม่ได้รับผลกระทบ\n` +
      `• **ไม่สามารถย้อนกลับหรือกู้คืนได้!**\n\n` +
      `หากแน่ใจแล้ว ให้กดปุ่ม **[🚨 ยืนยันลบข้อมูลทั้งหมด]** ด้านล่าง`
    )
    .setColor('#C0392B')
    .setFooter({ text: 'SARAWAT DATA MANAGER • Confirmation Stage' })
    .setTimestamp();
}

function buildDataManagerConfirmButtons(catKey) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn_datamgr_confirm_${catKey}`)
      .setLabel('🚨 ยืนยันลบข้อมูลทั้งหมดในหมวดนี้')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('btn_datamgr_back')
      .setLabel('❌ ยกเลิก / กลับหน้าหลัก')
      .setStyle(ButtonStyle.Secondary)
  );
}

/**
 * 🔻 ปลดตำแหน่งผู้นำของสารวัตร (กลับเป็นสารวัตรทั่วไป MEMBER)
 */
async function executeDemoteLeader(memberId, operatorId, guild) {
  const { data: member, error } = await supabase
    .from('members')
    .select('*')
    .eq('id', memberId)
    .single();

  if (error || !member) {
    throw new Error('ไม่พบข้อมูลสารวัตรในระบบ');
  }

  const prevRole = member.role;
  const prevShiftRole = member.shift_role;

  await supabase
    .from('members')
    .update({
      role: 'MEMBER',
      shift_role: 'MEMBER',
      updated_at: new Date()
    })
    .eq('id', memberId);

  const { error: leadershipDeleteError } = await supabase
    .from('shift_leadership').delete().eq('member_id', memberId);
  if (leadershipDeleteError) console.warn('[DEMOTE_LEADER] Could not clear shift assignments:', leadershipDeleteError.message);

  // ปรับยศใน Discord
  if (member.discord_id && guild) {
    try {
      const guildMember = await guild.members.fetch(member.discord_id).catch(() => null);
      if (guildMember) {
        const leadershipRoles = [
          ROLE_IDS.ADMIN,
          ROLE_IDS.PRESIDENT,
          ROLE_IDS.VICE_PRESIDENT,
          ROLE_IDS.HEAD_S,
          ROLE_IDS.DEPUTY_S,
          ...Object.values(ROLE_IDS.HEADS || {}),
          ...Object.values(ROLE_IDS.DEPUTIES || {})
        ].filter(Boolean);

        for (const rid of leadershipRoles) {
          if (guildMember.roles?.cache?.has(rid)) {
            await guildMember.roles.remove(rid).catch(() => {});
          }
        }
      }
    } catch (e) {
      console.warn('[DEMOTE_LEADER] Discord role remove error:', e.message);
    }
  }

  // บันทึก Log ไปยังห้อง #log
  await sendBotActionLog(guild, {
    title: '🔻 ปลดตำแหน่งผู้นำ (กลับเป็นสารวัตรทั่วไป)',
    description: `ปลดตำแหน่งผู้นำของ **[${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})** กลับสู่สถานะสารวัตรนักเรียนทั่วไปประจำผลัดเวร`,
    fields: [
      { name: '👤 สารวัตร', value: `[${member.duty_id || '-'}] ${member.nickname} (<@${member.discord_id}>)`, inline: true },
      { name: '🎖️ ตำแหน่งเดิม', value: `${prevRole === 'PRESIDENT' ? 'ประธาน' : prevRole === 'VICE_PRESIDENT' ? 'รองประธาน' : prevShiftRole === 'SHIFT_HEAD' ? 'หัวหน้าเวร' : prevShiftRole === 'SHIFT_DEPUTY' ? 'รองหัวหน้าเวร' : 'ผู้นำ'}`, inline: true },
      { name: '🛡️ สถานะใหม่', value: 'สารวัตรนักเรียนทั่วไป (MEMBER)', inline: true }
    ],
    color: '#E67E22',
    actor: operatorId ? `<@${operatorId}>` : '⚙️ ระบบอัตโนมัติ'
  });

  return { success: true, member, prevRole, prevShiftRole };
}

/**
 * 🚫 ปลดพ้นสภาพสารวัตรนักเรียน (คืนรหัสเวร, ถอดยศทั้งหมด, ปลดประจำการ)
 */
async function executeDismissMember(memberId, operatorId, guild) {
  const { data: member, error } = await supabase
    .from('members')
    .select('*')
    .eq('id', memberId)
    .single();

  if (error || !member) {
    throw new Error('ไม่พบข้อมูลสารวัตรในระบบ');
  }

  const freedDutyId = member.duty_id;
  const freedDay = member.duty_day;

  await supabase
    .from('members')
    .update({
      status: 'INACTIVE',
      duty_id: null,
      duty_day: null,
      role: 'MEMBER',
      shift_role: 'MEMBER',
      profile_image_url: null,
      updated_at: new Date()
    })
    .eq('id', memberId);

  const { error: leadershipDeleteError } = await supabase
    .from('shift_leadership').delete().eq('member_id', memberId);
  if (leadershipDeleteError) console.warn('[DISMISS_MEMBER] Could not clear shift assignments:', leadershipDeleteError.message);

  // ปรับยศใน Discord
  if (member.discord_id && guild) {
    try {
      const guildMember = await guild.members.fetch(member.discord_id).catch(() => null);
      if (guildMember) {
        const rolesToRemove = [
          ROLE_IDS.ADMIN,
          ROLE_IDS.VERIFIED,
          ROLE_IDS.PRESIDENT,
          ROLE_IDS.VICE_PRESIDENT,
          ROLE_IDS.HEAD_S,
          ROLE_IDS.DEPUTY_S,
          ROLE_IDS.DAYS?.S,
          ...Object.values(ROLE_IDS.DAYS || {}),
          ...Object.values(ROLE_IDS.HEADS || {}),
          ...Object.values(ROLE_IDS.DEPUTIES || {})
        ].filter(Boolean);

        for (const rid of rolesToRemove) {
          if (guildMember.roles?.cache?.has(rid)) {
            await guildMember.roles.remove(rid).catch(() => {});
          }
        }

        if (ROLE_IDS.UNVERIFIED) {
          await guildMember.roles.add(ROLE_IDS.UNVERIFIED).catch(() => {});
        }

        // ลบ prefix [Duty ID] ออกจากชื่อเล่น
        if (guildMember.nickname && guildMember.nickname.startsWith('[')) {
          const cleanedNick = guildMember.nickname.replace(/^\[.*?\]\s*/, '');
          await guildMember.setNickname(cleanedNick.slice(0, 32)).catch(() => {});
        }
      }
    } catch (e) {
      console.warn('[DISMISS_MEMBER] Discord role/nick error:', e.message);
    }
  }

  // บันทึก Log ไปยังห้อง #log
  await sendBotActionLog(guild, {
    title: '🚫 ปลดพ้นสภาพสารวัตรนักเรียน (คืนรหัสเวร)',
    description: `ปลดพ้นสภาพสารวัตรนักเรียนของ **${member.first_name} ${member.last_name} (${member.nickname})** คืนรหัสเวร \`[${freedDutyId || '-'}]\` สู่ระบบแล้ว`,
    fields: [
      { name: '👤 อดีตสารวัตร', value: `${member.first_name} ${member.last_name} (${member.nickname})`, inline: true },
      { name: '🆔 รหัสเวรที่คืน', value: `\`${freedDutyId || '-'}\``, inline: true },
      { name: '📅 ผลัดเวรเดิม', value: `${getDayName(freedDay)}`, inline: true }
    ],
    color: '#C0392B',
    actor: operatorId ? `<@${operatorId}>` : '⚙️ ระบบอัตโนมัติ'
  });

  return { success: true, member, freedDutyId, freedDay };
}

/**
 * ⛔ เมนูหลักเปิดระบบปลดหน้าที่ (รองรับทั้ง /demote และกดปุ่ม)
 */
async function handleOpenDemoteMenu(interaction, targetUser = null, page = 0) {
  if (interaction.deferred || interaction.replied) {
    // already handled
  } else {
    await interaction.deferReply({ ephemeral: true });
  }

  if (targetUser) {
    const { data: member } = await supabase
      .from('members')
      .select('*')
      .eq('discord_id', targetUser.id)
      .eq('status', 'ACTIVE')
      .maybeSingle();

    if (!member) {
      await interaction.editReply({
        content: `⚠️ ไม่พบข้อมูลสารวัตรสถานะปกติของ <@${targetUser.id}> ในฐานข้อมูล (อาจยังไม่ได้รับการอนุมัติ หรือพ้นสภาพไปแล้ว)`,
        embeds: [],
        components: []
      });
      return;
    }

    return await renderDemoteLevelSelection(interaction, member);
  }

  const { data: members, error } = await supabase
    .from('members')
    .select('*')
    .eq('status', 'ACTIVE')
    .order('duty_day')
    .order('duty_id');

  if (error || !members || members.length === 0) {
    await interaction.editReply({
      content: '⚠️ ไม่มีข้อมูลสารวัตรที่ปฏิบัติหน้าที่อยู่ในระบบขณะนี้',
      embeds: [],
      components: []
    });
    return;
  }

  const { data: leadershipAssignments = [] } = await supabase
    .from('shift_leadership').select('member_id, shift_code, position');

  const selectRows = buildPaginatedMemberSelectComponents({
    members,
    page,
    customId: 'select_demote_target_member',
    placeholder: '🔍 เลือกสารวัตรที่ต้องการปลดหน้าที่ / ถอดยศ',
    pageCustomIdPrefix: 'btn_page_demote',
    formatOption: (m) => {
      const dayText = getDayName(m.duty_day);
      const shiftPositions = leadershipAssignments.filter(a => a.member_id === m.id)
        .map(a => `${a.position === 'HEAD' ? 'หัวหน้า' : 'รอง'}(${canonicalShiftCode(a.shift_code)})`).join(', ');
      const curRole = m.role === 'PRESIDENT' ? '👑 ประธาน' :
                      m.role === 'VICE_PRESIDENT' ? '🎖️ รองประธาน' :
                      shiftPositions || 'สารวัตรทั่วไป';
      return {
        label: `[${m.duty_id || '-'}] ${m.nickname} (${m.first_name} ${m.last_name})`.slice(0, 100),
        description: `${dayText} | ตำแหน่ง: ${curRole}`.slice(0, 100),
        value: m.id
      };
    }
  });
  const cancelRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_cancel_demote')
      .setLabel('❌ ยกเลิก')
      .setStyle(ButtonStyle.Secondary)
  );
  const allComponents = [...selectRows, cancelRow];

  const embed = new EmbedBuilder()
    .setTitle('⛔ เมนูปลดหน้าที่และถอดยศสารวัตรนักเรียน')
    .setDescription(
      'โปรดเลือกสารวัตรที่ต้องการดำเนินการจากเมนูด้านล่าง:\n\n' +
      '• **ระดับ 1 (🔻):** ปลดเฉพาะตำแหน่งผู้นำ (ประธาน/รองประธาน/หัวหน้าเวร) กลับเป็นสารวัตรทั่วไป\n' +
      '• **ระดับ 2 (🚫):** ปลดพ้นสภาพสารวัตร คืนรหัสเวรว่าง และถอดยศสารวัตรทั้งหมด'
    )
    .setColor('#E74C3C')
    .setFooter({ text: 'SARAWAT Command Center • ระบบปลดหน้าที่' });

  await interaction.editReply({
    embeds: [embed],
    components: allComponents
  });
}

/**
 * 📋 แสดงตัวเลือก ระดับ 1 (ปลดผู้นำ) vs ระดับ 2 (ปลดพ้นสภาพ) ให้ผู้ใช้เลือก
 */
async function renderDemoteLevelSelection(interaction, member) {
  const dayText = getDayName(member.duty_day);
  const { data: leadershipAssignments = [] } = await supabase
    .from('shift_leadership').select('shift_code, position').eq('member_id', member.id);
  const shiftPositions = leadershipAssignments.map(a => `${a.position === 'HEAD' ? 'หัวหน้าเวร' : 'รองหัวหน้าเวร'} (${canonicalShiftCode(a.shift_code)})`);
  const isLeader = member.role === 'PRESIDENT' ||
                   member.role === 'VICE_PRESIDENT' ||
                   leadershipAssignments.length > 0;

  const roleText = member.role === 'PRESIDENT' ? '👑 ประธานสารวัตรนักเรียน' :
                   member.role === 'VICE_PRESIDENT' ? '🎖️ รองประธานสารวัตรนักเรียน' :
                   shiftPositions.length ? shiftPositions.join(' • ') : '🛡️ สารวัตรนักเรียนทั่วไป';

  const embed = new EmbedBuilder()
    .setTitle('⛔ จัดการปลดหน้าที่ / ถอดยศสารวัตร')
    .setDescription(
      `👤 **สารวัตร:** **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
      `🆔 **รหัสเวร:** \`[${member.duty_id || '-'}]\` | **ผลัดเวร:** ${dayText}\n` +
      `🎖️ **ตำแหน่งปัจจุบัน:** **${roleText}**\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `กรุณาเลือกระดับการปลดหน้าที่ที่ต้องการดำเนินการ:`
    )
    .setColor('#E67E22')
    .setFooter({ text: 'SARAWAT Demote System • โปรดยืนยันก่อนดำเนินการ' });

  const btnLevel1 = new ButtonBuilder()
    .setCustomId(`btn_demote_level_1_${member.id}`)
    .setLabel('🔻 ระดับ 1: ปลดเฉพาะตำแหน่งผู้นำ')
    .setStyle(ButtonStyle.Primary);

  if (!isLeader) {
    btnLevel1.setDisabled(true);
    btnLevel1.setLabel('🔻 ระดับ 1: ไม่ได้ดำรงตำแหน่งผู้นำ');
  }

  const btnLevel2 = new ButtonBuilder()
    .setCustomId(`btn_demote_level_2_${member.id}`)
    .setLabel('🚫 ระดับ 2: ปลดพ้นสภาพสารวัตร (ถอดยศ/คืนรหัส)')
    .setStyle(ButtonStyle.Danger);

  const btnCancel = new ButtonBuilder()
    .setCustomId('btn_cancel_demote')
    .setLabel('❌ ยกเลิก')
    .setStyle(ButtonStyle.Secondary);

  const row = new ActionRowBuilder().addComponents(btnLevel1, btnLevel2, btnCancel);

  if (interaction.isStringSelectMenu() || interaction.isButton()) {
    await interaction.update({
      embeds: [embed],
      components: [row]
    });
  } else {
    await interaction.editReply({
      embeds: [embed],
      components: [row]
    });
  }
}

  return {
    executeDDay,
    executeKillFile,
    executePurgeSystemData,
    DATA_CATEGORIES,
    purgeAttendanceLocalDb,
    purgeCasesLocalCache,
    getCategoryCount,
    executeDeleteCategory,
    buildDataManagerPanelEmbed,
    buildDataManagerComponents,
    buildDataManagerConfirmEmbed,
    buildDataManagerConfirmButtons,
    executeDemoteLeader,
    executeDismissMember,
    handleOpenDemoteMenu,
    renderDemoteLevelSelection
  };
}

module.exports = { createAdminOps };
