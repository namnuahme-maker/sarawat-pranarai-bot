const fs = require('fs');
const path = require('path');

function createChannels(ctx) {
  const { client, supabase, botRoot, uploadToGoogleDrive } = ctx;
  const {
    getWebDashboardUrl,
    getShiftLabel,
    getDutyRoles,
    getTodayDutyCodes,
    getLeadershipRoleIdsForMember,
    DAY_NAMES,
    APPROVAL_CHANNEL_ID,
    VERIFY_CHANNEL_ID,
    PHOTO_CHANNEL_ID,
    ATTENDANCE_CHANNEL_ID,
    PHOTO_VAULT_CHANNEL_NAME,
    getOrCreatePhotoVaultChannel
  } = ctx;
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

function findChannel(guild, idOrName) {
  if (!guild || !idOrName) return null;
  if (guild.channels.cache.has(idOrName)) {
    return guild.channels.cache.get(idOrName);
  }
  return guild.channels.cache.find(c => c.name.includes(idOrName));
}

async function sendLostFoundGuidePanel(channel) {
  if (!channel) return null;
  const embed = new EmbedBuilder()
    .setTitle('📦 จุดรับแจ้งสิ่งของที่พบเจอ (LOST & FOUND HUB)')
    .setDescription(
      'ศูนย์กลางรับแจ้งและบันทึกสิ่งของที่เก็บได้ภายในโรงเรียนพระนารายณ์\n\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      '📌 **ขั้นตอนการบันทึกของหายเข้าระบบ (ง่ายๆ ใน 2 ขั้น):**\n' +
      '1️⃣ **[ส่งรูปภาพ]** — แนบส่งรูปถ่ายสิ่งของที่เก็บได้ เข้ามาในห้องนี้ได้ทันที\n' +
      '2️⃣ **[เลือกหมวด & กรอกชื่อ]** — บอทจะเปิดเมนูให้เลือกหมวดหมู่ และเด้งกล่องข้อความให้ระบุชื่อสิ่งของและสถานที่พบ\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
      '⚡ *ระบบจะใช้ Discord เป็น Host จัดเก็บรูปภาพ และส่งข้อมูลขึ้นหน้าเว็บศูนย์บัญชาการสารวัตรทันที*'
    )
    .setColor('#F39C12')
    .setFooter({ text: 'ฝ่ายบริหารงานสารวัตรนักเรียน • โรงเรียนพระนารายณ์' });

  const files = [];
  const bannerPath = path.join(botRoot, 'assets', 'panel_send_photo.jpg');
  if (fs.existsSync(bannerPath)) {
    files.push(new AttachmentBuilder(bannerPath, { name: 'panel_send_photo.jpg' }));
    embed.setImage('attachment://panel_send_photo.jpg');
  }

  const lostFormUrl = process.env.GOOGLE_FORM_LOST_CLAIM_URL || 'https://forms.google.com';
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('🌐 ตรวจสอบคลังของหาย (Web)')
      .setStyle(ButtonStyle.Link)
      .setURL(`${getWebDashboardUrl()}/lost-found`),
    new ButtonBuilder()
      .setLabel('📝 แจ้งของตัวเองหาย (Google Form)')
      .setStyle(ButtonStyle.Link)
      .setURL(lostFormUrl)
  );

  return await channel.send({ embeds: [embed], components: [row], files });
}

async function sendVerifyPanel(channel) {
  if (!channel) return null;
  const embed = new EmbedBuilder()
    .setTitle('🛡️ จุดลงทะเบียนสารวัตรนักเรียนใหม่')
    .setDescription(
      'ยินดีต้อนรับสารวัตรนักเรียนโรงเรียนพระนารายณ์ทุกท่าน เข้าสู่ระบบบริหารงานดิจิทัล\n\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      '📌 **ขั้นตอนการลงทะเบียน (ทำจบในช่องนี้):**\n' +
      '1️⃣ **[กรอกข้อมูลสารวัตร]** — ค้นหาชื่อ-นามสกุล หรือกรอกข้อมูลใหม่ และเลือกรอบเวร\n' +
      '2️⃣ **[ส่งรูปถ่ายหน้าตรง]** — แนบรูปถ่ายหน้าตรงในเครื่องแบบ ส่งเข้ามาในช่องนี้ได้ทันที\n' +
      '3️⃣ **[ยืนยันรูป & ส่งอนุมัติ]** — ตรวจสอบรูปและกดยืนยัน บอทจะส่งคำขอให้คณะผู้บริหารตรวจสอบ\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
      '👉 *กดปุ่ม **"🛡️ เริ่มต้นลงทะเบียนสารวัตร"** ด้านล่างเพื่อเริ่มทำรายการทันที*'
    )
    .setColor('#3498DB')
    .setFooter({ text: 'ฝ่ายบริหารงานสารวัตรนักเรียน • โรงเรียนพระนารายณ์' });

  const files = [];
  const bannerPath = path.join(botRoot, 'assets', 'panel_input_data.jpg');
  if (fs.existsSync(bannerPath)) {
    files.push(new AttachmentBuilder(bannerPath, { name: 'panel_input_data.jpg' }));
    embed.setImage('attachment://panel_input_data.jpg');
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_start_verify')
      .setLabel('🛡️ เริ่มต้นลงทะเบียนสารวัตร')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('btn_check_my_registration_status')
      .setLabel('👁️ ตรวจสอบสถานะของฉัน (เฉพาะคุณที่เห็น)')
      .setStyle(ButtonStyle.Secondary)
  );

  return await channel.send({ embeds: [embed], components: [row], files });
}

async function sendPhotoPanel(channel) {
  if (!channel) return null;
  const embed = new EmbedBuilder()
    .setTitle('📸 จุดส่งรูปโปรไฟล์สำหรับทำบัตรสารวัตรนักเรียน (3D ID Card)')
    .setDescription(
      'สารวัตรนักเรียนที่ผ่านการอนุมัติแล้ว สามารถส่งรูปถ่ายหน้าตรงเพื่อจัดทำบัตรประจำตัวได้ที่นี่\n\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      '📌 **ขั้นตอนการส่งรูปทำบัตร (อัตโนมัติ 100%):**\n' +
      '1️⃣ **[อัปโหลดรูปภาพ]** — แนบรูปถ่ายหน้าตรงในเครื่องแบบของคุณ ส่งเข้ามาในห้องนี้ได้ทันที\n' +
      '2️⃣ **[ระบบผูกข้อมูล]** — บอทจะตรวจจับและบันทึกรูปเข้ากับรหัสเวรและชื่อของคุณในระบบ\n' +
      '3️⃣ **[ตรวจสอบผล]** — กดปุ่ม **"🔍 ตรวจสอบรูปภาพของฉัน"** เพื่อดูรูปตัวอย่างและสถานะ\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' +
      '*(หมายเหตุ: ต้องผ่านการยืนยันตัวตนที่ห้อง 🛡️│ยืนยันตัวตน เรียบร้อยก่อนนะครับ)*'
    )
    .setColor('#9B59B6')
    .setFooter({ text: 'กลุ่มงานสารวัตรนักเรียน • โรงเรียนพระนารายณ์' });

  const files = [];
  const bannerPath = path.join(botRoot, 'assets', 'panel_send_photo.jpg');
  if (fs.existsSync(bannerPath)) {
    files.push(new AttachmentBuilder(bannerPath, { name: 'panel_send_photo.jpg' }));
    embed.setImage('attachment://panel_send_photo.jpg');
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_check_my_photo')
      .setLabel('🔍 ตรวจสอบรูปภาพของฉัน')
      .setStyle(ButtonStyle.Primary)
  );

  return await channel.send({ embeds: [embed], components: [row], files });
}

async function sendInspectorServicePanel(channel) {
  if (!channel) return null;

  const embed = new EmbedBuilder()
    .setTitle('🛎️ ศูนย์บริการสารวัตรนักเรียน | SARAWAT SERVICE')
    .setDescription(
      'ยินดีต้อนรับสู่ศูนย์บริการสารวัตรนักเรียน โรงเรียนพระนารายณ์\n' +
      'กรุณากดเลือกบริการที่ต้องการทำรายการด้านล่างนี้:\n\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      '🚨 **1. ขอออกปฏิบัติหน้าที่ (Emergency Incident Dispatch)**\n' +
      'เปิดคดีฉุกเฉินทันที (ก่อวิวาท / เหตุน่าสงสัย) พร้อมแจ้งเตือนประธาน คุณครู และหัวหน้าเวรวันนั้น\n\n' +
      '🔍 **2. ขออนุญาตออกตรวจ (Patrol Ticket)**\n' +
      'เปิดเคสขออนุญาตออกตรวจพื้นที่ตามรอบเวร ส่งรูปภาพหลักฐานยืนยันตัวตน และบันทึกรายงานผลตรวจ\n\n' +
      '📁 **3. ส่งหลักฐานคดี (Incident & Evidence)**\n' +
      'ส่งรายงานเหตุการณ์ บันทึกการตรวจพบสิ่งผิดระเบียบ หรือแนบภาพ/คลิป Bodycam หลักฐานคดี\n\n' +
      '✏️ **4. แก้ไขข้อมูลส่วนตัว (Edit Profile)**\n' +
      'เปลี่ยนรูปถ่ายหน้าตรง 1 นิ้ว (อัปเดตบัตรทันที) หรือยื่นแก้ไขข้อมูลตัวอักษรเพื่อส่งผู้บริหารอนุมัติ\n\n' +
      '📝 **5. แจ้งขอลาเวรปฏิบัติหน้าที่ (Leave Request)**\n' +
      'แจ้งขอลาเวรด่วน พร้อมระบุผู้ปฏิบัติหน้าที่แทน ระบบจะส่งข้อความแจ้งเตือนหาหัวหน้าเวรทันที\n\n' +
      '🌐 **6. เว็บไซต์ศูนย์บัญชาการ (Web Command Center)**\n' +
      'เข้าสู่ระบบเว็บศูนย์บัญชาการสารวัตรนักเรียน เพื่อดูสถิติ, คดี, และทำเนียบสารวัตรแบบ Real-time\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━'
    )
    .setColor('#0EA5E9')
    .setFooter({ text: 'SARAWAT-BOT • ระบบบริการสารวัตรนักเรียน' });

  const files = [];
  const bannerPath = path.join(botRoot, 'assets', 'panel_all_in_one.jpg');
  if (fs.existsSync(bannerPath)) {
    files.push(new AttachmentBuilder(bannerPath, { name: 'panel_service.jpg' }));
    embed.setImage('attachment://panel_service.jpg');
  }

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_request_inspection')
      .setLabel('🚨 ขอออกปฏิบัติหน้าที่')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('btn_service_request_inspection')
      .setLabel('🔍 ขออนุญาตออกตรวจ')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('btn_service_submit_evidence')
      .setLabel('📁 ส่งหลักฐานคดี')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('btn_service_edit_profile')
      .setLabel('✏️ แก้ไขข้อมูลตัวเอง')
      .setStyle(ButtonStyle.Success)
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_request_leave')
      .setLabel('📝 แจ้งขอลาเวร')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setLabel('🌐 เว็บไซต์ระบบ')
      .setStyle(ButtonStyle.Link)
      .setURL(getWebDashboardUrl())
  );

  return await channel.send({ embeds: [embed], components: [row1, row2], files });
}

async function sendAppointPanel(channel) {
  if (!channel) return null;
  const embed = new EmbedBuilder()
    .setTitle('👑 ศูนย์บริหารและแต่งตั้งตำแหน่งสารวัตรนักเรียน')
    .setDescription(
      '*(สงวนสิทธิ์เฉพาะประธานสารวัตร, รองประธาน และคณะผู้บริหารเท่านั้น)*\n\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      '👑 **แต่งตั้งผู้นำฝ่ายและหัวหน้าเวร**\n' +
      'แต่งตั้งตำแหน่ง **ประธาน**, **รองประธาน**, **หัวหน้าเวร** หรือ **รองหัวหน้าเวร**\n\n' +
      '⛔ **ปลดหน้าที่และถอดยศ**\n' +
      'ปลดยศผู้นำกลับเป็นสมาชิกทั่วไป หรือปลดพ้นสภาพสารวัตรนักเรียน คืนรหัสเวร\n\n' +
      '👥 **ตรวจสอบทำเนียบสารวัตร**\n' +
      'ดูรายชื่อสารวัตรทั้งหมดที่ปฏิบัติหน้าที่อยู่ในปัจจุบัน แยกตามผลัดเวร\n\n' +
      '📄 **ขอใบตารางเช็คชื่อ A4 มาตรฐาน**\n' +
      'ขอใบตารางเช็คชื่อลงเวลาประจำเวร 12 สัปดาห์ ขนาดกระดาษ A4 พร้อมสั่งพิมพ์ใช้งานได้ทันที\n\n' +
      '🌐 **ศูนย์บัญชาการสารวัตรนักเรียน (Web Command)**\n' +
      'เปิดหน้าเว็บแดชบอร์ดสำหรับผู้บริหาร เพื่อจัดการข้อมูลและตรวจสอบสถิติเชิงลึก\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━'
    )
    .setColor('#F1C40F')
    .setFooter({ text: 'SARAWAT-BOT • ระบบบริหารงานสารวัตรนักเรียน' });

  const files = [];
  const bannerPath = path.join(botRoot, 'assets', 'panel_all_in_one.jpg');
  if (fs.existsSync(bannerPath)) {
    files.push(new AttachmentBuilder(bannerPath, { name: 'panel_all_in_one.jpg' }));
    embed.setImage('attachment://panel_all_in_one.jpg');
  }

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_open_appoint_menu')
      .setLabel('👑 แต่งตั้งตำแหน่ง')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('btn_open_demote_menu')
      .setLabel('⛔ ปลดหน้าที่ / ถอดยศ')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('btn_inspect_roster')
      .setLabel('👥 ตรวจสอบทำเนียบ')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('btn_set_semester')
      .setLabel('🎓 ภาคเรียน')
      .setStyle(ButtonStyle.Primary)
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_request_attendance')
      .setLabel('📄 ขอใบเช็คชื่อ A4')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setLabel('🌐 แดชบอร์ด (Web)')
      .setStyle(ButtonStyle.Link)
      .setURL(getWebDashboardUrl())
  );

  return await channel.send({ embeds: [embed], components: [row1, row2], files });
}

async function purgeChannelMessages(channel, limit = 100) {
  if (!channel || !channel.isTextBased()) return;
  // ป้องกันไม่ให้ลบข้อความในห้องคลังเก็บรูปสำรองถาวรเด็ดขาด
  if (channel.name && (channel.name === PHOTO_VAULT_CHANNEL_NAME || channel.name.includes('คลังเก็บรูปสำรอง'))) {
    return;
  }
  try {
    const fetched = await channel.messages.fetch({ limit }).catch(() => null);
    if (!fetched || fetched.size === 0) return;

    const now = Date.now();
    const recent = fetched.filter(m => (now - m.createdTimestamp) < 14 * 24 * 60 * 60 * 1000);
    const older = fetched.filter(m => (now - m.createdTimestamp) >= 14 * 24 * 60 * 60 * 1000);

    if (recent.size > 0) {
      await channel.bulkDelete(recent, true).catch(() => {});
    }
    for (const msg of older.values()) {
      if (msg.author.id === client.user.id) {
        await msg.delete().catch(() => {});
      }
    }
  } catch (err) {
    console.warn(`[PURGE] Failed to purge ${channel.name}:`, err.message);
  }
}

async function syncAllMemberRoles(guild) {
  const { data: activeMembers } = await supabase
    .from('members')
    .select('*')
    .eq('status', 'ACTIVE')
    .not('discord_id', 'is', null);

  if (!activeMembers || activeMembers.length === 0) {
    return { success: false, message: 'ℹ️ ไม่พบสมาชิกสถานะ ACTIVE ที่มี Discord ID ในฐานข้อมูล', successCount: 0, failCount: 0 };
  }

  let leadershipAssignments = [];
  try {
    const { data: assignments, error: leadershipError } = await supabase
      .from('shift_leadership').select('member_id, shift_code, position');
    if (!leadershipError && assignments) leadershipAssignments = assignments;
  } catch (e) {}

  const leadershipRolesByMember = new Map();
  for (const assignment of leadershipAssignments || []) {
    const roleId = assignment.position === 'HEAD'
      ? ROLE_IDS.HEADS[canonicalShiftCode(assignment.shift_code)]
      : ROLE_IDS.DEPUTIES[canonicalShiftCode(assignment.shift_code)];
    if (!roleId) continue;
    leadershipRolesByMember.set(assignment.member_id, [
      ...(leadershipRolesByMember.get(assignment.member_id) || []), roleId
    ]);
  }

  let successCount = 0;
  let failCount = 0;
  const errors = [];

  for (const m of activeMembers) {
    try {
      const gm = await guild.members.fetch(m.discord_id).catch(() => null);
      if (!gm) continue;

      const rolesToAdd = [ROLE_IDS.VERIFIED, ...getDutyRoles(m.duty_day)];
      if (m.role === 'ADMIN' && ROLE_IDS.ADMIN) rolesToAdd.push(ROLE_IDS.ADMIN);
      if (m.role === 'TEACHER' && ROLE_IDS.TEACHER) rolesToAdd.push(ROLE_IDS.TEACHER);
      if (m.role === 'PRESIDENT' && ROLE_IDS.PRESIDENT) rolesToAdd.push(ROLE_IDS.PRESIDENT);
      if (m.role === 'VICE_PRESIDENT' && ROLE_IDS.VICE_PRESIDENT) rolesToAdd.push(ROLE_IDS.VICE_PRESIDENT);

      const assignedLeadership = leadershipRolesByMember.get(m.id);
      if (assignedLeadership?.length) rolesToAdd.push(...assignedLeadership);

      const validRoles = rolesToAdd.filter(rid => rid && guild.roles.cache.has(rid));
      if (validRoles.length > 0) {
        await gm.roles.add(validRoles);
      }

      const allManagedRoles = [
        ...Object.values(ROLE_IDS.DAYS || {}),
        ...Object.values(ROLE_IDS.HEADS || {}),
        ...Object.values(ROLE_IDS.DEPUTIES || {}),
        ROLE_IDS.ADMIN,
        ROLE_IDS.TEACHER,
        ROLE_IDS.PRESIDENT,
        ROLE_IDS.VICE_PRESIDENT
      ].filter(rid => rid && guild.roles.cache.has(rid));
      const obsoleteRoles = allManagedRoles.filter(rid => !validRoles.includes(rid) && gm.roles.cache.has(rid));
      if (obsoleteRoles.length > 0) {
        await gm.roles.remove(obsoleteRoles).catch(() => {});
      }
      if (ROLE_IDS.UNVERIFIED && gm.roles.cache.has(ROLE_IDS.UNVERIFIED)) {
        await gm.roles.remove(ROLE_IDS.UNVERIFIED).catch(() => {});
      }

      if (m.duty_id) {
        const newNick = `[${m.duty_id}] ${m.nickname} (${m.first_name})`;
        await gm.setNickname(newNick.slice(0, 32)).catch(() => {});
      }

      successCount++;
    } catch (err) {
      failCount++;
      errors.push(`${m.nickname}: ${err.message}`);
    }
  }

  return {
    success: true,
    successCount,
    failCount,
    hasPermissionError: failCount > 0 && errors[0]?.includes('Missing Permissions')
  };
}

/**
 * 📁 ซิงค์รูปภาพและสื่อทั้งหมดจากระบบเข้าสู่ Google Drive ย้อนหลัง
 * (รูปโปรไฟล์สารวัตร, หลักฐานคดี/Bodycam, รูปของหาย)
 */
async function syncAllMediaToGoogleDrive() {
  const result = {
    profileCount: 0,
    evidenceCount: 0,
    lostCount: 0,
    errors: []
  };

  try {
    // 1. ซิงค์รูปโปรไฟล์สารวัตรทั้งหมด
    const { data: members } = await supabase
      .from('members')
      .select('id, first_name, last_name, nickname, duty_id, profile_image_url')
      .not('profile_image_url', 'is', null);

    if (members && members.length > 0) {
      for (const m of members) {
        if (!m.profile_image_url || !m.profile_image_url.startsWith('http')) continue;
        try {
          const res = await fetch(m.profile_image_url);
          if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer());
            const filename = `profile_${(m.duty_id || 'SW').replace(/[^a-zA-Z0-9_-]/g, '_')}_${(m.first_name || m.nickname || m.id)}.jpg`;
            const gRes = await uploadToGoogleDrive(buf, filename, {
              category: 'profile',
              memberName: `${m.first_name || ''} ${m.last_name || ''}`.trim() || m.nickname,
              dutyId: m.duty_id || '-'
            });
            if (gRes && gRes.success) {
              result.profileCount++;
            }
          }
        } catch (pErr) {
          result.errors.push(`Profile ${m.duty_id}: ${pErr.message}`);
        }
      }
    }

    // 2. ซิงค์รูปหลักฐานคดีและคลิป Bodycam
    const { data: cases } = await supabase
      .from('cases')
      .select('case_id, evidence_urls')
      .not('evidence_urls', 'is', null);

    if (cases && cases.length > 0) {
      for (const c of cases) {
        if (!Array.isArray(c.evidence_urls)) continue;
        for (let i = 0; i < c.evidence_urls.length; i++) {
          const url = c.evidence_urls[i];
          if (!url || !url.startsWith('http')) continue;
          try {
            const res = await fetch(url);
            if (res.ok) {
              const buf = Buffer.from(await res.arrayBuffer());
              const ext = url.includes('.mp4') ? 'mp4' : (url.includes('.png') ? 'png' : 'jpg');
              const filename = `evidence_${c.case_id}_${i + 1}.${ext}`;
              const gRes = await uploadToGoogleDrive(buf, filename, {
                category: 'evidence',
                caseId: c.case_id
              });
              if (gRes && gRes.success) {
                result.evidenceCount++;
              }
            }
          } catch (cErr) {
            result.errors.push(`Case ${c.case_id}: ${cErr.message}`);
          }
        }
      }
    }

    // 3. ซิงค์รูปสิ่งของที่พบเจอ (Lost & Found)
    try {
      const { data: lostClaims } = await supabase
        .from('lost_claims')
        .select('claim_code, photo_url')
        .not('photo_url', 'is', null);

      if (lostClaims && lostClaims.length > 0) {
        for (const item of lostClaims) {
          if (!item.photo_url || !item.photo_url.startsWith('http')) continue;
          try {
            const res = await fetch(item.photo_url);
            if (res.ok) {
              const buf = Buffer.from(await res.arrayBuffer());
              const filename = `lost_${(item.claim_code || Date.now())}.jpg`;
              const gRes = await uploadToGoogleDrive(buf, filename, {
                category: 'lost_found',
                itemCode: item.claim_code
              });
              if (gRes && gRes.success) {
                result.lostCount++;
              }
            }
          } catch (lErr) {
            result.errors.push(`Lost ${item.claim_code}: ${lErr.message}`);
          }
        }
      }

      // 3.1 ซิงค์รูปสิ่งของที่พบเจอ (lost_items) เข้า Google Drive 03_สิ่งของที่พบเจอ
      const { data: lostItems } = await supabase
        .from('lost_items')
        .select('id, item_code, title, image_url, gdrive_file_id')
        .is('gdrive_file_id', null)
        .not('image_url', 'is', null);

      if (lostItems && lostItems.length > 0) {
        for (const item of lostItems) {
          if (!item.image_url || !item.image_url.startsWith('http')) continue;
          try {
            const res = await fetch(item.image_url);
            if (res.ok) {
              const buf = Buffer.from(await res.arrayBuffer());
              const filename = `${item.item_code || item.id}.jpg`;
              const gRes = await uploadToGoogleDrive(buf, filename, {
                category: 'lost_found',
                folderId: process.env.GDRIVE_LOST_FOLDER_ID || '1que123Zlr8ewcC5KD4Gx5DLZSbyJeapQ',
                itemCode: item.item_code,
                title: item.title
              });
              if (gRes && gRes.success) {
                await supabase.from('lost_items').update({
                  gdrive_file_id: gRes.fileId,
                  gdrive_url: gRes.webViewLink
                }).eq('id', item.id);
                result.lostCount++;
              }
            }
          } catch (lErr) {
            result.errors.push(`LostItem ${item.item_code}: ${lErr.message}`);
          }
        }
      }
    } catch (e) {}

  } catch (err) {
    result.errors.push(`Sync failed: ${err.message}`);
  }

  return result;
}

/**
 * 🛡️ ตั้งค่าสิทธิ์ให้สารวัตรทุกคนสามารถเข้าถึงห้องระบบได้ (ศูนย์บริการ / จุดรับแจ้งของหาย)
 * @param {Guild} guild 
 * @param {GuildChannel} channel 
 * @param {Object} options 
 * @param {boolean} options.allowSend - อนุญาตให้ส่งข้อความ/แนบไฟล์ได้หรือไม่ (true สำหรับแจ้งของหาย, false สำหรับศูนย์บริการ)
 */
async function ensureInspectorChannelAccess(guild, channel, { allowSend = false } = {}) {
  if (!guild || !channel || !channel.permissionOverwrites) return;
  try {
    // 1. ซ่อนห้องจาก @everyone
    if (guild.roles?.everyone) {
      await channel.permissionOverwrites.edit(guild.roles.everyone.id, {
        ViewChannel: false
      }).catch(err => console.warn(`[PERMS] ไม่สามารถซ่อนห้อง #${channel.name} จาก @everyone:`, err.message));
    }

    // 2. ซ่อนห้องจาก UNVERIFIED (ถ้ามี)
    if (ROLE_IDS.UNVERIFIED && guild.roles?.cache?.has(ROLE_IDS.UNVERIFIED)) {
      await channel.permissionOverwrites.edit(ROLE_IDS.UNVERIFIED, {
        ViewChannel: false
      }).catch(() => {});
    }

    // 3. รวบรวมทุกบทบาทที่เป็นสารวัตร
    const inspectorRoleIds = new Set();
    if (ROLE_IDS.VERIFIED && guild.roles?.cache?.has(ROLE_IDS.VERIFIED)) {
      inspectorRoleIds.add(ROLE_IDS.VERIFIED);
    }
    if (guild.roles?.cache) {
      guild.roles.cache.forEach(r => {
        if (r.name.includes('สารวัตรนักเรียน') || r.name.includes('สารวัตร')) {
          inspectorRoleIds.add(r.id);
        }
      });
    }
    Object.values(ROLE_IDS.DAYS || {}).forEach(rid => {
      if (rid && guild.roles?.cache?.has(rid)) inspectorRoleIds.add(rid);
    });
    Object.values(ROLE_IDS.HEADS || {}).forEach(rid => {
      if (rid && guild.roles?.cache?.has(rid)) inspectorRoleIds.add(rid);
    });
    Object.values(ROLE_IDS.DEPUTIES || {}).forEach(rid => {
      if (rid && guild.roles?.cache?.has(rid)) inspectorRoleIds.add(rid);
    });
    if (ROLE_IDS.ADMIN && guild.roles?.cache?.has(ROLE_IDS.ADMIN)) inspectorRoleIds.add(ROLE_IDS.ADMIN);
    if (ROLE_IDS.TEACHER && guild.roles?.cache?.has(ROLE_IDS.TEACHER)) inspectorRoleIds.add(ROLE_IDS.TEACHER);
    if (ROLE_IDS.PRESIDENT && guild.roles?.cache?.has(ROLE_IDS.PRESIDENT)) inspectorRoleIds.add(ROLE_IDS.PRESIDENT);
    if (ROLE_IDS.VICE_PRESIDENT && guild.roles?.cache?.has(ROLE_IDS.VICE_PRESIDENT)) inspectorRoleIds.add(ROLE_IDS.VICE_PRESIDENT);

    // 4. สิทธิ์ของสารวัตร
    const inspectorPerms = {
      ViewChannel: true,
      ReadMessageHistory: true
    };
    if (allowSend) {
      inspectorPerms.SendMessages = true;
      inspectorPerms.AttachFiles = true;
      inspectorPerms.EmbedLinks = true;
    } else {
      inspectorPerms.SendMessages = false;
    }

    for (const rid of inspectorRoleIds) {
      await channel.permissionOverwrites.edit(rid, inspectorPerms).catch(err => {
        console.warn(`[PERMS] ไม่สามารถตั้งสิทธิ์ Role ${rid} ใน #${channel.name}:`, err.message);
      });
    }

    // 5. ให้สิทธิ์บอท (Client User / me) สิทธิ์เต็มเสมอ
    const me = guild.members?.me || (client.user && guild.members?.cache?.get(client.user.id));
    if (me) {
      await channel.permissionOverwrites.edit(me.id, {
        ViewChannel: true,
        SendMessages: true,
        EmbedLinks: true,
        AttachFiles: true,
        ManageMessages: true,
        ReadMessageHistory: true
      }).catch(() => {});
    }

    console.log(`[PERMS] 🛡️ อัปเดตสิทธิ์ห้อง #${channel.name} ให้สารวัตร (${inspectorRoleIds.size} บทบาท) สำเร็จ [allowSend: ${allowSend}]`);
  } catch (err) {
    console.error(`[PERMS] Error setting permissions for #${channel.name}:`, err);
  }
}

/**
 * 🔄 เคลียร์ข้อความเก่าและติดตั้งแผงฟีเจอร์เวอร์ชันล่าสุดในทุกช่องระบบ (ไม่ใช่ D-Day ข้อมูลไม่หาย)
 */
async function refreshAllChannelsAndPanels(guild, options = { purge: true }) {
  if (!guild) return { success: false, reason: 'No guild' };
  console.log(`[REFRESH] 🔄 เริ่มต้นเคลียร์ข้อความเก่าและติดตั้งแผงฟีเจอร์สำหรับ: ${guild.name}`);
  const result = {
    refreshedChannels: 0,
    errors: []
  };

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
      console.log(`[REFRESH] 🗑️ ลบห้องอัปโหลดรูปเดิม #${chPhoto.name} เพื่อรวมเข้ากับ #🛡️│ลงทะเบียนสารวัตรใหม่`);
      await chPhoto.delete('รวมช่องเข้ากับห้อง #🛡️│ลงทะเบียนสารวัตรใหม่').catch(() => {});
    }
    const chAttendance = findChannel(guild, process.env.ATTENDANCE_CHANNEL_ID) ||
      findChannel(guild, '📑│เช็คชื่อ') ||
      findChannel(guild, 'เช็คชื่อ');
    if (chAttendance) {
      console.log(`[REFRESH] 🗑️ ลบห้องเช็คชื่อ #${chAttendance.name} ตามคำสั่งผู้ใช้งาน`);
      await chAttendance.delete('ลบช่องเช็คชื่อตามคำสั่งผู้ใช้งาน').catch(() => {});
    }
    const chApproval = findChannel(guild, process.env.APPROVAL_CHANNEL_ID) || guild.channels.cache.find(c => c.name.includes('อนุมัติสมาชิก'));
    const chAllInOne = findChannel(guild, '👑│ผู้นำ-all-in-one') || findChannel(guild, '👑│ห้องประชุมหัวหน้า');
    let chLostFound = findChannel(guild, '📦│แจ้งพบของหาย') ||
      findChannel(guild, 'แจ้งพบของหาย') ||
      guild.channels.cache.find(c => c.name.includes('ของหาย'));

    if (!chLostFound) {
      try {
        const catTarget = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && (c.name.includes('ปฏิบัติการ') || c.name.includes('ศูนย์รับเรื่อง') || c.name.includes('คดี') || c.name.includes('บริการ'))) || null;
        const verifiedRole = guild.roles.cache.find(r => r.name.includes('สารวัตรนักเรียน'));
        const overwrites = [
          { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] }
        ];
        if (verifiedRole) {
          overwrites.push({
            id: verifiedRole.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.AttachFiles,
              PermissionsBitField.Flags.EmbedLinks
            ]
          });
        }
        chLostFound = await guild.channels.create({
          name: '📦│แจ้งพบของหาย',
          type: ChannelType.GuildText,
          parent: catTarget ? catTarget.id : null,
          topic: 'ศูนย์รับแจ้งและบันทึกสิ่งของที่พบเจอ (ส่งรูปภาพในห้องนี้เพื่อบันทึกของหาย)',
          permissionOverwrites: overwrites
        });
        console.log(`[REFRESH] 📦 สร้างห้องแจ้งพบของหายสำเร็จ: #${chLostFound.name}`);
      } catch (e) {
        console.warn('[REFRESH] ไม่สามารถสร้างห้องแจ้งพบของหาย:', e.message);
      }
    }

    if (chVerify) {
      if (options.purge) await purgeChannelMessages(chVerify);
      await sendVerifyPanel(chVerify);
      result.refreshedChannels++;
    }

    // ยกเลิกการรีเฟรชช่องเช็คชื่อ เนื่องจากลบช่องออกแล้ว

    if (chAllInOne) {
      if (options.purge) await purgeChannelMessages(chAllInOne);
      await sendAppointPanel(chAllInOne);
      result.refreshedChannels++;
    }

    if (chLostFound) {
      if (options.purge) await purgeChannelMessages(chLostFound);
      await sendLostFoundGuidePanel(chLostFound);
      await ensureInspectorChannelAccess(guild, chLostFound, { allowSend: true });
      result.refreshedChannels++;
    }

    let chInspectorService = findChannel(guild, '🛎️│บริการสารวัตร') ||
      findChannel(guild, 'บริการสารวัตร') ||
      guild.channels.cache.find(c => c.name.includes('บริการสารวัตร'));

    if (!chInspectorService) {
      try {
        const catDuty = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && (c.name.includes('ปฏิบัติการประจำเวร') || c.name.includes('ปฏิบัติการ'))) || null;
        const verifiedRole = guild.roles.cache.find(r => r.name.includes('สารวัตรนักเรียน'));
        const overwrites = [
          { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] }
        ];
        if (verifiedRole) {
          overwrites.push({
            id: verifiedRole.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.ReadMessageHistory
            ],
            deny: [PermissionsBitField.Flags.SendMessages]
          });
        }
        chInspectorService = await guild.channels.create({
          name: '🛎️│บริการสารวัตร',
          type: ChannelType.GuildText,
          parent: catDuty ? catDuty.id : null,
          topic: 'ศูนย์บริการสารวัตรนักเรียน: ขออนุญาตตัว / ลาเวร และส่งหลักฐานคดี',
          permissionOverwrites: overwrites
        });
        console.log(`[REFRESH] 🛎️ สร้างห้องบริการสารวัตรสำเร็จ: #${chInspectorService.name}`);
      } catch (e) {
        console.warn('[REFRESH] ไม่สามารถสร้างห้องบริการสารวัตร:', e.message);
      }
    }

    if (chInspectorService) {
      if (options.purge) await purgeChannelMessages(chInspectorService);
      await sendInspectorServicePanel(chInspectorService);
      await ensureInspectorChannelAccess(guild, chInspectorService, { allowSend: true });
      result.refreshedChannels++;
    }

    if (chApproval && options.purge) {
      await purgeChannelMessages(chApproval);
      result.refreshedChannels++;
    }

    console.log(`[REFRESH] ✅ รีเฟรชและเคลียร์ช่องระบบสำเร็จ ${result.refreshedChannels} ช่อง (ข้อมูลฐานข้อมูลคงเดิม 100% ไม่ใช่ D-Day)`);
    return { success: true, count: result.refreshedChannels };
  } catch (err) {
    console.error('[REFRESH] Error refreshing channels:', err.message);
    return { success: false, error: err.message };
  }
}

async function getOrCreateLogChannel(guild) {
  if (!guild || !guild.channels || !guild.channels.cache) return null;

  // 1. ตรวจสอบผ่าน LOG_CHANNEL_ID ใน .env
  if (process.env.LOG_CHANNEL_ID && guild.channels.cache.has && guild.channels.cache.has(process.env.LOG_CHANNEL_ID)) {
    return guild.channels.cache.get(process.env.LOG_CHANNEL_ID);
  }

  // 2. ค้นหาช่องที่มีชื่อว่า log (case-insensitive) เช่น "log", "Log", "LOG", "📋│log", "bot-log", "logs"
  const isLogChan = (c) => {
    if (!c || typeof c.isTextBased !== 'function' || !c.isTextBased()) return false;
    const n = (c.name || '').toLowerCase();
    return n === 'log' || n === 'logs' || n.includes('log') || n.includes('audit-log');
  };

  let existing = null;
  if (typeof guild.channels.cache.find === 'function') {
    existing = guild.channels.cache.find(isLogChan);
  } else if (typeof guild.channels.cache.values === 'function') {
    existing = Array.from(guild.channels.cache.values()).find(isLogChan);
  }
  if (existing) return existing;

  // 3. หากยังไม่มีในเซิร์ฟเวอร์ และมีสิทธิ์สร้างห้อง ให้สร้างช่อง "log" ให้อัตโนมัติ
  if (typeof guild.channels.create !== 'function') return null;

  try {
    let parentCategory = null;
    if (typeof guild.channels.cache.find === 'function') {
      parentCategory = guild.channels.cache.find(c => c && c.type === 4 && ((c.name || '').includes('บริหาร') || (c.name || '').includes('ระบบ')));
    } else if (typeof guild.channels.cache.values === 'function') {
      parentCategory = Array.from(guild.channels.cache.values()).find(c => c && c.type === 4 && ((c.name || '').includes('บริหาร') || (c.name || '').includes('ระบบ')));
    }

    const overwrites = [];
    if (guild.roles?.everyone?.id) {
      overwrites.push({ id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] });
    }

    const newChan = await guild.channels.create({
      name: 'log',
      type: 0, // GuildText
      parent: parentCategory ? parentCategory.id : undefined,
      permissionOverwrites: overwrites,
      topic: 'ห้องบันทึกการกระทำและการแจ้งเตือนของ SARAWAT-BOT (Action Logs)'
    });
    console.log(`[LOG] 📋 สร้างช่อง Log อัตโนมัติ: #${newChan.name} (${newChan.id})`);

    const welcomeEmbed = new EmbedBuilder()
      .setTitle('📋 [SARAWAT AUDIT LOG] เริ่มต้นระบบบันทึกการทำงาน')
      .setDescription('ช่องนี้ใช้สำหรับบันทึกการกระทำและการแจ้งเตือนที่สำคัญของ SARAWAT-BOT ทั้งหมด\nเช่น การแจ้งเตือนเวรประจำวัน, การขอลาเวร, และการอนุมัติสมาชิก')
      .setColor('#3498DB')
      .setTimestamp();
    await newChan.send({ embeds: [welcomeEmbed] }).catch(() => {});

    return newChan;
  } catch (err) {
    console.warn('[LOG] ⚠️ ไม่สามารถสร้างห้อง Log อัตโนมัติได้:', err.message);
    return null;
  }
}

/**
 * 📣 ส่งบันทึกการกระทำของบอทเข้าห้อง Log (Audit Action Logger)
 */
async function sendBotActionLog(guild, {
  title,
  description,
  fields = [],
  color = '#3498DB',
  actor = '⚙️ ระบบอัตโนมัติ (SARAWAT-BOT)',
  thumbnail = null
}) {
  try {
    if (!guild) return null;
    const logChan = await getOrCreateLogChannel(guild);
    if (!logChan) {
      console.log(`[ACTION LOG] ${title}: ${description}`);
      return null;
    }

    const embed = new EmbedBuilder()
      .setTitle(title)
      .setDescription(description)
      .setColor(color)
      .addFields(
        { name: '👤 ผู้ดำเนินการ', value: actor, inline: true },
        ...fields
      )
      .setFooter({ text: `SARAWAT Action Logger • เวลาไทย: ${new Date().toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok' })}` })
      .setTimestamp();

    if (thumbnail) embed.setThumbnail(thumbnail);

    return await logChan.send({ embeds: [embed] });
  } catch (err) {
    console.warn('[ACTION LOG] ⚠️ ส่ง Log ไม่สำเร็จ:', err.message);
    return null;
  }
}

/**
 * 📋 รวบยอดข้อมูลการลาเวรของผลัดนั้นให้อยู่ในการ์ดเดียว และส่งแบบ Realtime ให้หัวหน้าเวรและห้องเวร
 */
async function broadcastConsolidatedShiftLeaveCard(guild, dutyDay, newLeave = null, actor = null) {
  if (!guild || !dutyDay) return { success: false, reason: 'Missing guild or dutyDay' };

  const baseDay = baseDutyDay(dutyDay);
  const matchingCodes = baseDay === 'S'
    ? ['S', 'MS', 'TS', 'WS', 'ThS', 'FS']
    : [baseDay, baseDay === 'Th' ? 'ThS' : `${baseDay}S`, ...(baseDay === 'Th' ? ['ThS'] : []), 'S'];

  // 1. ดึงสมาชิกทั้งหมดที่สังกัดเวรนี้
  const { data: shiftMembers = [] } = await supabase
    .from('members')
    .select('*')
    .eq('status', 'ACTIVE')
    .in('duty_day', expandDutyDayAliases(matchingCodes))
    .order('duty_id', { ascending: true });

  // 2. ดึงรายการลาของเวรนี้ที่สร้างในวันนี้ (UTC+7 Thailand)
  const now = new Date();
  const bkkDateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);
  const thaiMidnight = new Date(`${bkkDateParts}T00:00:00+07:00`);

  const { data: rawLeaves = [] } = await supabase
    .from('leave_requests')
    .select('*, members(*)')
    .in('duty_day', expandDutyDayAliases(matchingCodes))
    .gte('created_at', thaiMidnight.toISOString())
    .order('created_at', { ascending: false });

  // จัดกลุ่มและ Deduplicate การลาต่อ 1 สมาชิก (เอาใบขอล่าสุด)
  const leavesMap = new Map();
  for (const l of rawLeaves) {
    if (!leavesMap.has(l.member_id)) {
      leavesMap.set(l.member_id, l);
    }
  }
  const leaves = Array.from(leavesMap.values());
  const leaveMemberIds = new Set(leaves.map(l => l.member_id));
  const activeOnDuty = shiftMembers.filter(m => !leaveMemberIds.has(m.id));

  const total = shiftMembers.length;
  const leaveCount = leaves.length;
  const onDutyCount = activeOnDuty.length;
  const readinessPct = total > 0 ? Math.round((onDutyCount / total) * 100) : 0;

  const todayThaiDate = now.toLocaleDateString('th-TH', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Bangkok'
  });
  const shiftLabel = getShiftLabel(dutyDay);

  // รูปแบบรายการผู้ลา (ลดอีโมจิที่ไม่จำเป็น)
  const leaveListFormatted = leaves.map((l, idx) => {
    const mem = l.members || shiftMembers.find(m => m.id === l.member_id) || {};
    const nick = String(mem.nickname || mem.first_name || '').replace(/^คุณ/, '');
    const name = `[${mem.duty_id || 'สารวัตร'}] คุณ${nick}${mem.grade_class ? ` (${mem.grade_class})` : ''}`;
    const period = l.shift_period || 'ทั้งวัน';
    const type = l.leave_type || 'ลากิจ';
    const reason = l.reason || '-';
    const sub = (l.substitute_name && l.substitute_name !== '-') ? ` | คนแทน: **${l.substitute_name}**` : '';
    return `**${idx + 1}. ${name}**\n   └ **${type}** (${period}) • *${reason}*${sub}`;
  }).join('\n\n');

  // จัดเรียงและจัดรูปแบบรายชื่อผู้พร้อมปฏิบัติหน้าที่แบบ List down ทีละคนตามรหัสเวร
  const sortedOnDuty = [...activeOnDuty].sort((a, b) => {
    return (a.duty_id || '').localeCompare(b.duty_id || '', undefined, { numeric: true, sensitivity: 'base' });
  });

  const onDutyFormatted = sortedOnDuty.length > 0
    ? sortedOnDuty.map(m => {
        const nick = String(m.nickname || m.first_name || '').replace(/^คุณ/, '');
        return `• \`[${m.duty_id || 'เวร'}]\` คุณ${nick}`;
      }).join('\n')
    : '_ไม่มีสารวัตรพร้อมปฏิบัติหน้าที่_';

  const cardColor = leaveCount === 0 ? '#2ECC71' : (onDutyCount > 0 ? '#F39C12' : '#E74C3C');

  const consolidatedEmbed = new EmbedBuilder()
    .setTitle('สรุปยอดการลาเวรประจำผลัด')
    .setDescription(
      `# เวร${DAY_NAMES[baseDay] || dutyDay} (${shiftLabel})\n` +
      `• **ประจำวันที่:** **${todayThaiDate}**\n` +
      `• **อัปเดตล่าสุด:** <t:${Math.floor(Date.now() / 1000)}:R>\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `### สรุปความพร้อมกำลังพล\n` +
      `• กำลังพลตามตารางทั้งหมด: **${total}** นาย\n` +
      `• ขอยอดลาเวร: **${leaveCount}** นาย\n` +
      `• พร้อมปฏิบัติหน้าที่จริง: **${onDutyCount}** นาย (${readinessPct}%)\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `### รายชื่อสารวัตรที่ขอลาเวร (${leaveCount} นาย):\n` +
      `${leaveListFormatted || 'ไม่มีสารวัตรขอลาเวรในผลัดนี้ (กำลังพลพร้อม 100%)'}\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `### สารวัตรที่พร้อมปฏิบัติหน้าที่ (${onDutyCount} นาย):\n` +
      `${onDutyFormatted}`
    )
    .setColor(cardColor)
    .setFooter({ text: 'กลุ่มงานสารวัตรนักเรียน โรงเรียนพระนารายณ์ • Real-time Duty Roster' })
    .setTimestamp();

  const webUrl = getWebDashboardUrl();
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('🌐 ตรวจสอบในเว็บแดชบอร์ด')
      .setStyle(ButtonStyle.Link)
      .setURL(`${webUrl}/`),
    new ButtonBuilder()
      .setCustomId(`btn_refresh_shift_leaves_${dutyDay}`)
      .setLabel('🔄 รีเฟรชยอดลา')
      .setStyle(ButtonStyle.Secondary)
  );

  // ส่ง/อัปเดตเข้าช่องเวรประจำวัน
  const dayChannelNameMap = {
    'M': 'เวรวันจันทร์-m',
    'T': 'เวรวันอังคาร-t',
    'W': 'เวรวันพุธ-w',
    'Th': 'เวรวันพฤหัสบดี-ts',
    'F': 'เวรวันศุกร์-f',
    'S': 'เวรพิเศษ-s'
  };
  const targetChannelKeyword = dayChannelNameMap[baseDay] || `เวร${DAY_NAMES[baseDay]}`;
  const allChans = guild.channels?.cache?.values ? Array.from(guild.channels.cache.values()) : [];
  const dayChannel = allChans.find(c => c && typeof c.isTextBased === 'function' && c.isTextBased() && (
    (c.name || '').includes(targetChannelKeyword) ||
    (baseDay === 'Th' && (c.name || '').includes('เวรวันพฤหัสบดี'))
  ));

  if (dayChannel) {
    try {
      const messages = await dayChannel.messages.fetch({ limit: 10 }).catch(() => null);
      const existingMsg = messages?.find(m => m.author.id === client.user.id && m.embeds?.[0]?.title?.includes('สรุปยอดการลาเวรประจำผลัด'));
      if (existingMsg) {
        await existingMsg.edit({ embeds: [consolidatedEmbed], components: [row] });
      } else {
        await dayChannel.send({ embeds: [consolidatedEmbed], components: [row] });
      }
    } catch (chanErr) {
      console.warn(`[BROADCAST] Failed to send to day channel ${targetChannelKeyword}:`, chanErr.message);
    }
  }

  // ส่งเข้า DM ของหัวหน้าเวรและรองหัวหน้าเวร (ถ้ามีแต่งตั้งไว้)
  const targetLeadershipShifts = baseDay === 'S' ? ['S'] : [baseDay, 'S'];
  let headAssignments = [];
  try {
    const { data: lAssignments, error: lErr } = await supabase
      .from('shift_leadership').select('member_id').in('shift_code', expandShiftCodeAliases(targetLeadershipShifts));
    if (!lErr && Array.isArray(lAssignments)) headAssignments = lAssignments;
  } catch (e) {}

  const headIds = [...new Set((headAssignments || []).map(a => a.member_id).filter(Boolean))];
  let heads = [];
  if (headIds.length) {
    const { data: hList } = await supabase
      .from('members').select('*').in('id', headIds).not('discord_id', 'is', null).eq('status', 'ACTIVE');
    if (Array.isArray(hList)) heads = hList;
  }
  if (!heads.length) {
    try {
      const { data: legacyHeads } = await supabase
        .from('members')
        .select('*')
        .in('duty_day', expandDutyDayAliases(targetLeadershipShifts))
        .in('shift_role', ['SHIFT_HEAD', 'SHIFT_DEPUTY'])
        .not('discord_id', 'is', null)
        .eq('status', 'ACTIVE');
      if (Array.isArray(legacyHeads)) heads = legacyHeads;
    } catch (e) {}
  }

  let headDmCount = 0;
  for (const h of heads) {
    try {
      const u = await client.users.fetch(h.discord_id);
      if (u) {
        await u.send({ embeds: [consolidatedEmbed], components: [row] });
        headDmCount++;
      }
    } catch (e) {}
  }

  // ส่งบันทึกเข้าห้อง Log (Audit Logger)
  await sendBotActionLog(guild, {
    title: '📝 [อัปเดตยอดลาเวรแบบ Realtime] สรุปยอดการลาประจำผลัด',
    description: `มีการอัปเดตข้อมูลการลาในผลัด **เวร${DAY_NAMES[baseDay] || dutyDay}** ระบบได้รวบข้อมูลยอดลาทั้งหมดให้อยู่ในการ์ดเดียว และส่งรายงานสรุปให้หัวหน้าเวรเรียบร้อยแล้ว`,
    color: '#E67E22',
    actor: actor || '👮 สารวัตรผู้ขอลา',
    fields: [
      { name: '👥 สรุปกำลังพล', value: `ทั้งหมด: **${total}** นาย\nลาเวร: **${leaveCount}** นาย\nพร้อมปฏิบัติหน้าที่: **${onDutyCount}** นาย (${readinessPct}%)`, inline: true },
      { name: '🏷️ ผู้ขอล่าสุด', value: newLeave ? `คุณ**${newLeave.nickname}** (${newLeave.leave_type || 'ลา'})\nเหตุผล: ${newLeave.reason || '-'}` : 'ไม่มีข้อมูลใหม่', inline: true },
      { name: '📨 การส่งแจ้งเตือน', value: `ช่องเวร: ${dayChannel ? `<#${dayChannel.id}>` : '-'}\nหัวหน้าเวร (DM): ${headDmCount} ท่าน`, inline: false }
    ]
  });

  return {
    success: true,
    total,
    leaveCount,
    onDutyCount,
    readinessPct,
    headDmCount
  };
}

/**
 * 🔔 ระบบส่งแจ้งเตือนส่วนตัวว่า "วันนี้เป็นเวรของคุณ" พร้อมปุ่มกดขอลาเวรด่วน
 */
async function sendDailyDutyReminders(guild, options = { dryRun: false, forceDay: null, actor: null }) {
  const targetCodes = options.forceDay
    ? [options.forceDay, options.forceDay === 'Th' ? 'ThS' : `${options.forceDay}S`, 'S']
    : getTodayDutyCodes();

  if (targetCodes.length === 0 && !options.forceDay) {
    return {
      success: true,
      count: 0,
      codes: targetCodes,
      message: 'วันนี้เป็นวันหยุดสุดสัปดาห์ ไม่มีเวรประจำวันตามตารางปกติ'
    };
  }

  const { data: members, error } = await supabase
    .from('members')
    .select('*')
    .eq('status', 'ACTIVE')
    .in('duty_day', expandDutyDayAliases(targetCodes))
    .not('discord_id', 'is', null);

  if (error) throw error;
  if (!members || members.length === 0) {
    return {
      success: true,
      count: 0,
      codes: targetCodes,
      message: `ไม่พบสารวัตรที่มีเวรตรงกับรหัส (${targetCodes.join(', ')}) ในวันนี้`
    };
  }

  const todayThaiDate = new Date().toLocaleDateString('th-TH', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Bangkok'
  });

  let sentCount = 0;
  const errors = [];
  const remindedList = [];

  for (const m of members) {
    const baseDay = baseDutyDay(m.duty_day);
    const shiftLabel = getShiftLabel(m.duty_day);

    const embed = new EmbedBuilder()
      .setTitle('🔔 แจ้งเตือนเวรสารวัตรนักเรียนประจำวัน')
      .setDescription(
        `# ☀️ วันนี้เป็นเวรปฏิบัติหน้าที่ของคุณ!\n\n` +
        `### 👮 [${m.duty_id || 'สารวัตร'}] คุณ${m.nickname} (${m.first_name} ${m.last_name})\n` +
        `📅 **ประจำวัน:** **${todayThaiDate}** (${shiftLabel})\n` +
        `⏰ **ข้อปฏิบัติ:** สวมปลอกแขน/เครื่องแบบสารวัตร และเข้าประจำจุดตรวจตามเวลา\n\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `### ⚠️ หากติดภารกิจและต้องการลาเวร\n` +
        `กดปุ่ม **"📝 ขอลาเวรวันนี้"** ด้านล่างได้ทันทีเพื่อเลือกประเภทการลาและระบุหมายเหตุ`
      )
      .setColor('#F39C12')
      .setFooter({ text: `เวร${DAY_NAMES[baseDay] || m.duty_day} • กลุ่มงานสารวัตรนักเรียน โรงเรียนพระนารายณ์` })
      .setTimestamp();

    // 🔐 สร้าง Signature Token สำหรับเชื่อมต่อเว็บเช็คชื่อของตนเองโดยตรง
    const authPayload = {
      id: m.id,
      member_id: m.id,
      duty_id: m.duty_id,
      first_name: m.first_name,
      last_name: m.last_name,
      nickname: m.nickname,
      duty_day: m.duty_day,
      discord_id: m.discord_id,
      grade_class: m.grade_class,
      student_no: m.student_no,
      action: 'attendance_checkin',
      exp: Math.floor(Date.now() / 1000) + 86400
    };
    const authToken = signAuthToken(authPayload);
    const checkinUrl = `${getWebDashboardUrl()}/attendance-checkin.html?auth=${authToken}`;

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel('เช็คชื่อ')
        .setStyle(ButtonStyle.Link)
        .setURL(checkinUrl)
        .setEmoji('📸'),
      new ButtonBuilder()
        .setCustomId(`btn_dm_quick_leave_${m.id}`)
        .setLabel('📝 ขอลาเวรวันนี้')
        .setStyle(ButtonStyle.Danger)
    );

    if (!options.dryRun) {
      try {
        const user = await client.users.fetch(m.discord_id);
        if (user) {
          await user.send({ embeds: [embed], components: [row] });
          sentCount++;
          remindedList.push(`• [${m.duty_id || 'สารวัตร'}] คุณ${m.nickname} (${m.first_name}) — ผลัด ${m.duty_day}`);
        }
      } catch (err) {
        errors.push(`${m.nickname}: ${err.message}`);
      }
    } else {
      sentCount++;
      remindedList.push(`• [${m.duty_id || 'สารวัตร'}] คุณ${m.nickname} (${m.first_name}) — ผลัด ${m.duty_day}`);
    }
  }

  // ส่งบันทึกการกระทำเข้าห้อง "Log"
  if (guild) {
    await sendBotActionLog(guild, {
      title: options.dryRun
        ? '🧪 [ทดสอบจำลอง] ตรวจสอบเวรสารวัตรประจำวัน (Dry-Run)'
        : '⏰ [แจ้งเตือนเวรประจำวัน] ส่งข้อความหาสารวัตรประจำวัน',
      description: options.dryRun
        ? 'ระบบทำการจำลองการตรวจเช็คเวรประจำวัน โดยไม่ส่งข้อความจริงไปยังสารวัตร'
        : 'ระบบได้ทำการส่งข้อความแจ้งเตือนส่วนตัว (DM) ไปยังสารวัตรที่มีเวรปฏิบัติหน้าที่วันนี้เรียบร้อยแล้ว',
      color: options.dryRun ? '#F1C40F' : '#2ECC71',
      actor: options.actor || (options.dryRun ? '🧪 โหมดทดสอบ (Dry-Run)' : '⚙️ ระบบตั้งเวลาอัตโนมัติ (06:30 น.)'),
      fields: [
        { name: '📅 วันที่ / ผลัดเป้าหมาย', value: `${todayThaiDate}\nรหัส: \`${targetCodes.join(', ')}\``, inline: true },
        { name: '📊 จำนวนที่แจ้งเตือน', value: `สำเร็จ: **${sentCount}** นาย\nจากทั้งหมด: **${members.length}** นาย`, inline: true },
        {
          name: `👮 รายชื่อสารวัตรที่ได้รับการแจ้งเตือน (${remindedList.length} นาย)`,
          value: remindedList.length > 0 ? remindedList.slice(0, 15).join('\n') + (remindedList.length > 15 ? `\n...และอีก ${remindedList.length - 15} นาย` : '') : 'ไม่มีสารวัตรเข้าเวรในผลัดนี้',
          inline: false
        }
      ]
    }).catch(e => console.warn('[LOG] Error logging duty reminder:', e.message));
  }

  return {
    success: true,
    count: sentCount,
    totalTargeted: members.length,
    codes: targetCodes,
    remindedList,
    errors
  };
}

/**
 * 🛠️ ระบบตรวจสอบและวินิจฉัยฟีเจอร์ทั้งหมดของ SARAWAT-BOT (Full Feature Diagnostic)
 */
async function runSystemDiagnostics(guild) {
  const report = {
    timestamp: new Date().toISOString(),
    guild: guild ? guild.name : 'Unknown',
    checks: [],
    overallSuccess: true
  };

  // 1. ตรวจสอบการเชื่อมต่อฐานข้อมูล Supabase
  try {
    const t0 = Date.now();
    const { count: mCount, error: mErr } = await supabase.from('members').select('*', { count: 'exact', head: true });
    const { count: cCount } = await supabase.from('cases').select('*', { count: 'exact', head: true });
    const { count: lCount } = await supabase.from('leave_requests').select('*', { count: 'exact', head: true });
    const latency = Date.now() - t0;
    if (mErr) throw mErr;
    report.checks.push({
      category: '🗄️ ฐานข้อมูล Supabase',
      pass: true,
      detail: `เชื่อมต่อสมบูรณ์ (${latency}ms) • สมาชิก: ${mCount || 0} คน | คดี: ${cCount || 0} คดี | บันทึกการลา: ${lCount || 0} ครั้ง`
    });
  } catch (err) {
    report.overallSuccess = false;
    report.checks.push({
      category: '🗄️ ฐานข้อมูล Supabase',
      pass: false,
      detail: `เกิดข้อผิดพลาด: ${err.message}`
    });
  }

  // 2. ตรวจสอบ Discord Gateway & Latency
  const wsPing = client.ws.ping;
  const isHealthyPing = wsPing >= 0 && wsPing < 600;
  if (!isHealthyPing) report.overallSuccess = false;
  report.checks.push({
    category: '⚡ Discord Gateway & Bot Ping',
    pass: isHealthyPing,
    detail: `สถานะ: ออนไลน์ • Latency: ${wsPing}ms`
  });

  // 3. ตรวจสอบห้องระบบสำคัญ
  if (guild) {
    const requiredChannels = [
      { key: 'VERIFY', name: '🛡️│ยืนยันตัวตน' },
      { key: 'SERVICE', name: process.env.INSPECTOR_SERVICE_CHANNEL_ID || '🛎️│บริการสารวัตร' },
      { key: 'APPOINT', name: '👑│ผู้นำ-all-in-one' },
      { key: 'APPROVAL', name: process.env.APPROVAL_CHANNEL_ID || 'อนุมัติสมาชิก' },
      { key: 'LOST_FOUND', name: '📦│แจ้งพบของหาย' }
    ];

    let foundCount = 0;
    const missing = [];
    for (const req of requiredChannels) {
      const ch = findChannel(guild, req.name) || guild.channels.cache.find(c => c.name.includes(req.name.split('│')[1] || req.name));
      if (ch) {
        foundCount++;
      } else {
        missing.push(req.name);
      }
    }

    const allChannelsFound = foundCount === requiredChannels.length;
    if (!allChannelsFound) report.overallSuccess = false;
    report.checks.push({
      category: '📁 ห้องระบบและแผงฟีเจอร์ (Channels)',
      pass: allChannelsFound,
      detail: allChannelsFound
        ? `พบห้องระบบครบทั้ง ${foundCount}/${requiredChannels.length} ห้อง`
        : `พบ ${foundCount}/${requiredChannels.length} ห้อง (ขาด: ${missing.join(', ')})`
    });
  }

  // 4. ตรวจสอบขีดจำกัดความยาวของ Modal Strings (<= 45 ตัวอักษร)
  const modalStrings = [
    { name: 'Request Inspection Target', text: 'สถานที่ / จุดตรวจ / เป้าหมาย' },
    { name: 'Request Inspection Reason', text: 'เหตุผล / วัตถุประสงค์ในการตรวจ' },
    { name: 'Request Inspection Officers', text: 'สารวัตรผู้ร่วมตรวจ (รหัสเวร/ชื่อ)' },
    { name: 'Request Inspection Urgency', text: 'ระดับความเร่งด่วน (ปกติ/ด่วน/ด่วนมาก)' },
    { name: 'Inspection Note', text: 'หมายเหตุ / คำสั่งการเพิ่มเติม' },
    { name: 'Inspection Finish Who', text: 'ใครทำ (รายชื่อสารวัตรผู้ตรวจ)' },
    { name: 'Inspection Finish What', text: 'ทำอะไร (สรุปผลการตรวจและสิ่งที่พบ)' },
    { name: 'Inspection Finish When', text: 'ตอนไหน (เวลาตรวจ เช่น 12:30 - 13:00 น.)' },
    { name: 'Inspection Finish Evidence', text: 'ไฟล์หลักฐาน / ลิงก์ไดรฟ์ (ถ้ามี)' },
    { name: 'Leave Shift Period', text: 'ช่วงเวลาที่ลา (เช้า/กลางวัน/เย็น/ทั้งวัน)' },
    { name: 'Leave Type', text: 'ประเภทการลา (ลาป่วย / ลากิจ / ติดสอบ)' },
    { name: 'Leave Substitute', text: 'สารวัตรที่เข้าเวรแทน (ถ้ามี)' }
  ];

  const failedStrings = modalStrings.filter(s => s.text.length > 45);
  if (failedStrings.length > 0) report.overallSuccess = false;
  report.checks.push({
    category: '📝 ขีดจำกัดความยาวฟิลด์ Modal (<= 45 ตัวอักษร)',
    pass: failedStrings.length === 0,
    detail: failedStrings.length === 0
      ? `ผ่านการตรวจสอบทุกฟิลด์ (${modalStrings.length} ฟิลด์ปลอดภัย 100%)`
      : `พบฟิลด์ที่เกินลิมิต: ${failedStrings.map(f => `${f.name} (${f.text.length})`).join(', ')}`
  });

  // 5. ตรวจสอบระบบแจ้งเตือนเวรและเวรประจำวัน
  const todayCodes = getTodayDutyCodes();
  const dayName = new Date().toLocaleDateString('th-TH', { weekday: 'long', timeZone: 'Asia/Bangkok' });
  try {
    const { count: dutyCount } = await supabase
      .from('members')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'ACTIVE')
    .in('duty_day', expandDutyDayAliases(todayCodes.length > 0 ? todayCodes : ['M']));
    report.checks.push({
      category: '🔔 ระบบแจ้งเตือนเวรประจำวัน (Duty Reminder)',
      pass: true,
      detail: `พร้อมทำงาน • วันนี้: ${dayName} (รหัสเวร: ${todayCodes.join(', ') || 'วันหยุด'}) • กำลังพลเวร: ${dutyCount || 0} นาย`
    });
  } catch (e) {
    report.checks.push({
      category: '🔔 ระบบแจ้งเตือนเวรประจำวัน (Duty Reminder)',
      pass: false,
      detail: `เกิดข้อผิดพลาด: ${e.message}`
    });
  }

  // 6. ตรวจสอบระบบจัดเก็บ Bodycam และหลักฐาน
  try {
    const fs = require('fs');
    const path = require('path');
    const uploadDir = path.join(botRoot, '..', 'web', 'public', 'uploads');
    const hasDir = fs.existsSync(uploadDir);
    report.checks.push({
      category: '📹 ระบบจัดเก็บคลิป Bodycam และหลักฐาน',
      pass: hasDir,
      detail: hasDir ? 'พร้อมใช้งาน (โฟลเดอร์ /web/public/uploads พร้อมรับไฟล์)' : 'ไม่พบโฟลเดอร์ uploads'
    });
  } catch (e) {
    report.checks.push({
      category: '📹 ระบบจัดเก็บคลิป Bodycam และหลักฐาน',
      pass: false,
      detail: `เกิดข้อผิดพลาด: ${e.message}`
    });
  }

  return report;
}

  return {
    findChannel,
    sendLostFoundGuidePanel,
    sendVerifyPanel,
    sendPhotoPanel,
    sendInspectorServicePanel,
    sendAppointPanel,
    purgeChannelMessages,
    syncAllMemberRoles,
    syncAllMediaToGoogleDrive,
    ensureInspectorChannelAccess,
    refreshAllChannelsAndPanels,
    getOrCreateLogChannel,
    sendBotActionLog,
    broadcastConsolidatedShiftLeaveCard,
    sendDailyDutyReminders,
    runSystemDiagnostics
  };
}

module.exports = { createChannels };
