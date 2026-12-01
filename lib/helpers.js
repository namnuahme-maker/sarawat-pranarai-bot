const fs = require('fs');
const path = require('path');

function createHelpers(ctx) {
  const { client, supabase, PORT, botRoot } = ctx;
  const {
    pendingPromptMessages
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

  const SETTINGS_FILE = path.join(botRoot, 'settings.json');

function getSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    }
  } catch (e) {}
  const auto = getCurrentQuarterAndYear();
  return {
    mode: 'auto',
    academic_year: auto.academicYear,
    quarter: auto.quarter,
    current_semester: auto.semesterName
  };
}

function getAcademicPeriod() {
  const auto = getCurrentQuarterAndYear(new Date());
  const settings = getSettings();

  if (settings.mode === 'manual' && settings.academic_year && settings.quarter) {
    const q = parseInt(settings.quarter, 10) || auto.quarter;
    const y = parseInt(settings.academic_year, 10) || auto.academicYear;
    const sem = (q === 3 || q === 4) ? 1 : 2;
    const quarterMonths = { 1: 'พ.ย. - ม.ค.', 2: 'ก.พ. - เม.ย.', 3: 'พ.ค. - ก.ค.', 4: 'ส.ค. - ต.ค.' };
    return {
      quarter: q,
      semester: sem,
      academicYear: y,
      isAuto: false,
      quarterName: `ไตรมาสที่ ${q} (${quarterMonths[q] || ''})`,
      semesterName: settings.current_semester || `ภาคเรียนที่ ${sem} ปีการศึกษา ${y}`,
      fullLabel: `ภาคเรียนที่ ${sem} / ปีการศึกษา ${y} • ประจำไตรมาสที่ ${q} (12 สัปดาห์)`
    };
  }

  return {
    ...auto,
    isAuto: true
  };
}

function updateAcademicPeriod({ academicYear, quarter, semester, mode = 'manual' }, userId = null) {
  const settings = getSettings();
  if (mode === 'auto') {
    settings.mode = 'auto';
    delete settings.academic_year;
    delete settings.quarter;
    const auto = getCurrentQuarterAndYear(new Date());
    settings.current_semester = auto.semesterName;
  } else {
    settings.mode = 'manual';
    if (academicYear) settings.academic_year = parseInt(academicYear, 10);
    if (quarter) settings.quarter = parseInt(quarter, 10);
    if (semester) {
      settings.current_semester = semester;
    } else {
      const q = settings.quarter || 1;
      const semNum = (q === 3 || q === 4) ? 1 : 2;
      settings.current_semester = `ภาคเรียนที่ ${semNum} ปีการศึกษา ${settings.academic_year}`;
    }
  }
  settings.updated_by = userId;
  settings.updated_at = new Date().toISOString();
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');

  // ซิงค์ไปยัง web/settings.json ด้วยถ้ามีโฟลเดอร์ web
  try {
    const webSettingsPath = path.join(botRoot, '..', 'web', 'settings.json');
    fs.writeFileSync(webSettingsPath, JSON.stringify(settings, null, 2), 'utf8');
  } catch (e) {}

  return getAcademicPeriod();
}

function updateSemester(semester, userId) {
  return updateAcademicPeriod({ semester, mode: 'manual' }, userId);
}

function getUploadDir() {
  const dir1 = path.join(botRoot, '..', 'web', 'public', 'uploads');
  if (fs.existsSync(path.join(botRoot, '..', 'web'))) return dir1;
  const dir2 = path.join(botRoot, 'web', 'public', 'uploads');
  if (fs.existsSync(path.join(botRoot, 'web'))) return dir2;
  return path.join(botRoot, 'uploads');
}

// ==========================================================
// 🛡️ MEMBER INPUT SANITIZERS & VALIDATORS
// ==========================================================
function cleanGradeClass(input) {
  if (!input) return '';
  let s = String(input).trim();
  s = s.replace(/^(ชั้น\s*)?(ม\.|ม|M\.|M)?\s*/i, '');
  s = s.replace(/\s*\/\s*/, '/');
  s = s.replace(/\s+/g, '');
  const match = s.match(/([1-6])\/([0-9]+)/);
  if (match) {
    return `${match[1]}/${match[2]}`;
  }
  return s;
}

function cleanFullName(input) {
  if (!input) return '';
  let s = String(input).trim().replace(/\s+/g, ' ');
  // ติดคำนำหน้า (นาย, นางสาว, นาง, ด.ช., ด.ญ.) กับชื่อจริงทันที
  s = s.replace(/^(นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s+/i, (m, p1) => p1);
  return s;
}

function getBaseUrl() {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, '');
  if (process.env.RENDER_EXTERNAL_URL) return process.env.RENDER_EXTERNAL_URL.replace(/\/$/, '');
  if (process.env.NODE_ENV === 'production') {
    return 'https://sarawat-pranarai-bot.onrender.com';
  }
  return `http://localhost:${PORT}`;
}

function getWebDashboardUrl() {
  return sharedGetWebDashboardUrl(process.env);
}

function buildBotServiceAuthHeaders() {
  const token = signAuthToken({
    id: 'bot_service',
    username: 'SARAWAT-BOT',
    role: 'ADMIN',
    isAdmin: true,
    isVerified: true,
    exp: Math.floor(Date.now() / 1000) + 300
  });
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

function buildBodycamUploadUrl({ caseId, channelId, discordId } = {}) {
  const webUrl = getWebDashboardUrl();
  const token = signAuthToken({
    id: discordId || 'discord_officer',
    caseId: caseId || '',
    channelId: channelId || '',
    action: 'bodycam_upload',
    exp: Math.floor(Date.now() / 1000) + 86400
  });
  const chanPart = channelId ? `&channelId=${encodeURIComponent(channelId)}` : '';
  return `${webUrl}/bodycam-upload?caseId=${encodeURIComponent(caseId || '')}${chanPart}&auth=${token}`;
}

function buildPaginatedMemberSelectComponents({ members, page = 0, customId, placeholder, formatOption, pageCustomIdPrefix }) {
  const list = Array.isArray(members) ? members : [];
  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const safePage = Math.max(0, Math.min(Number(page) || 0, totalPages - 1));
  const slice = list.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder(totalPages > 1 ? `${placeholder} (หน้า ${safePage + 1}/${totalPages})`.slice(0, 100) : placeholder);
  slice.forEach(m => selectMenu.addOptions(formatOption(m)));
  const rows = [new ActionRowBuilder().addComponents(selectMenu)];
  if (totalPages > 1 && pageCustomIdPrefix) {
    const pageRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`${pageCustomIdPrefix}_${safePage - 1}`).setLabel('◀️ ก่อนหน้า').setStyle(ButtonStyle.Secondary).setDisabled(safePage <= 0),
      new ButtonBuilder().setCustomId(`${pageCustomIdPrefix}_info_${safePage}`).setLabel(`หน้า ${safePage + 1}/${totalPages} (${list.length} นาย)`).setStyle(ButtonStyle.Secondary).setDisabled(true),
      new ButtonBuilder().setCustomId(`${pageCustomIdPrefix}_${safePage + 1}`).setLabel('ถัดไป ▶️').setStyle(ButtonStyle.Secondary).setDisabled(safePage >= totalPages - 1)
    );
    rows.push(pageRow);
  }
  return rows;
}

async function fetchActiveMemberOrWarn(interaction) {
  const { data: member } = await supabase
    .from('members')
    .select('*')
    .eq('discord_id', interaction.user.id)
    .eq('status', 'ACTIVE')
    .maybeSingle();
  if (!member) {
    const payload = { content: '⚠️ **ไม่พบข้อมูลสารวัตรในระบบ** กรุณายืนยันตัวตนในห้อง `#🛡️│ยืนยันตัวตน` ก่อนทำรายการครับ', ephemeral: true };
    if (interaction.deferred || interaction.replied) await interaction.editReply(payload); else await interaction.reply(payload);
    return null;
  }
  return member;
}

async function getLeadershipRoleIdsForMember(memberId) {
  if (!memberId) return [];
  try {
    const { data, error } = await supabase
      .from('shift_leadership')
      .select('shift_code, position')
      .eq('member_id', memberId);
    if (error) throw error;
    return (data || []).map(a => a.position === 'HEAD'
      ? ROLE_IDS.HEADS[canonicalShiftCode(a.shift_code)]
      : ROLE_IDS.DEPUTIES[canonicalShiftCode(a.shift_code)]).filter(Boolean);
  } catch (e) {
    console.error('[LEADERSHIP] Failed to load assignments:', e.message);
    return [];
  }
}

function getShiftLeader(members, assignments, shiftCode, position) {
  const memberId = (assignments || []).find(a => canonicalShiftCode(a.shift_code) === shiftCode && a.position === position)?.member_id;
  return (members || []).find(m => m.id === memberId) || null;
}

function memberBelongsToLeadershipShift(dutyDay, shiftCode) {
  const code = canonicalDutyDay(dutyDay);
  if (shiftCode === 'S') return code === 'S' || /S$/.test(code);
  if (shiftCode === 'Th') return ['Th', 'ThS'].includes(code);
  const specialVariants = { M: 'MS', T: 'TS', W: 'WS', F: 'FS' };
  return code === shiftCode || code === specialVariants[shiftCode];
}

const DAY_NAMES = {
  'M': 'วันจันทร์',
  'T': 'วันอังคาร',
  'W': 'วันพุธ',
  'Th': 'วันพฤหัสบดี',
  'ThS': 'วันพฤหัสบดี',
  'F': 'วันศุกร์',
  'S': 'พิเศษ (ทุกวัน)',
  'MS': 'วันจันทร์ (เวรพิเศษ)',
  'TS': 'วันอังคาร (เวรพิเศษ)',
  'WS': 'วันพุธ (เวรพิเศษ)',
  'FS': 'วันศุกร์ (เวรพิเศษ)'
};

function getDayName(code) {
  if (!code) return 'ไม่ระบุ';
  code = canonicalDutyDay(code);
  if (code === 'S') return 'เวรพิเศษ (ทุกวัน)';
  if (code.endsWith('S')) {
    const base = baseDutyDay(code);
    const baseName = DAY_NAMES[base] || base;
    return `เวร${baseName} (พิเศษ)`;
  }
  return `เวร${DAY_NAMES[code] || code}`;
}

function getShiftLabel(code) {
  if (!code) return 'ไม่ระบุ';
  code = canonicalDutyDay(code);
  if (code === 'S') return 'พิเศษ ทุกวัน (S)';
  if (code.endsWith('S')) {
    const base = baseDutyDay(code);
    const baseName = DAY_NAMES[base] || base;
    return `${baseName} + เวรพิเศษทุกวัน (${code})`;
  }
  return `${DAY_NAMES[code] || code} (${code})`;
}

/**
 * 🔒 สร้าง Rich Embed สำหรับแสดงข้อมูลผู้สมัครแบบส่วนตัว (Ephemeral) พร้อม 2 ปุ่มหลัก: ยืนยันข้อมูล และ แก้ไขข้อมูล
 */
function buildPrivateReviewCard(member) {
  const isSpecial = member.duty_day && member.duty_day.endsWith('S');
  const weekday = member.duty_day ? baseDutyDay(member.duty_day) : 'M';
  const weekdayName = DAY_NAMES[weekday] || weekday;
  const shiftLabel = getShiftLabel(member.duty_day);

  const photoUrl = (member.profile_image_url && member.profile_image_url.startsWith('http'))
    ? member.profile_image_url
    : (member.profile_image_url ? `${getWebDashboardUrl()}${member.profile_image_url}` : null);

  const embed = new EmbedBuilder()
    .setTitle('🛡️ ตรวจสอบข้อมูลการลงทะเบียนสารวัตร [เฉพาะคุณที่มองเห็น]')
    .setDescription(
      `สวัสดีครับคุณ **${member.first_name} ${member.last_name} (${member.nickname || '-'})**\n` +
      `นี่คือข้อมูลส่วนตัวและรูปถ่ายขนาด 1 นิ้วสำหรับจัดทำบัตรประจำตัว 3D ของคุณ:\n\n` +
      `👉 **คำแนะนำ:**\n` +
      `• **หากข้อมูลและรูปถูกต้องแล้ว:** กด **"✅ ยืนยันข้อมูล & ส่งขออนุมัติ"**\n` +
      `• **หากต้องการแก้ไขชื่อ ชั้น เลขที่ เบอร์ หรือเปลี่ยนรูปใหม่:** กด **"✏️ แก้ไขข้อมูล"**`
    )
    .addFields(
      {
        name: '👤 ข้อมูลสารวัตร',
        value: `• ชื่อ-สกุล: **${member.first_name} ${member.last_name}**\n• ชื่อเล่น: **${member.nickname || '-'}**\n• ชั้น/ห้อง: **ม.${member.grade_class || '-'}** เลขที่ **#${member.student_no || '-'}**`,
        inline: true
      },
      {
        name: '🛡️ ข้อมูลการปฏิบัติหน้าที่',
        value: `• วันประจำการ: **วัน${weekdayName} (${weekday})**\n• ผลัดเวรสุทธิ: **${shiftLabel}** ${isSpecial ? '⭐' : ''}\n• เบอร์โทรศัพท์: \`${member.phone_number || '-'}\``,
        inline: true
      },
      {
        name: '⏳ สถานะปัจจุบัน',
        value: '📋 **พร้อมส่งขออนุมัติ (รอการตรวจสอบและกดยืนยันจากคุณ)**',
        inline: false
      }
    )
    .setColor('#3498DB')
    .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์ (ข้อความนี้เห็นเฉพาะคุณ)' })
    .setTimestamp();

  if (photoUrl) {
    embed.setImage(photoUrl);
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn_confirm_send_approval_${member.id}`)
      .setLabel('✅ ยืนยันข้อมูล & ส่งขออนุมัติ')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`btn_edit_registration_info_${member.id}`)
      .setLabel('✏️ แก้ไขข้อมูล')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, row };
}

/**
 * 🧹 ลบข้อความการ์ดยืนยันการลงทะเบียน / การ์ดรูปถ่ายในห้องลงทะเบียนโดยอัตโนมัติเมื่อได้รับการอนุมัติหรือปฏิเสธ
 * รองรับการดึง Channel & Message ID ผ่าน 3 ชั้น (Cache Map -> Embed Footer -> Supabase crop_tokens)
 * พร้อมระบบสแกนเก็บกวาดข้อความตกค้างของบอทเพื่อรักษาความสะอาดของห้อง 100%
 */
async function deleteRegistrationPromptMessage(memberId, interaction, memberData) {
  try {
    let targetChanId = null;
    let targetMsgId = null;

    // ชั้นที่ 1: ตรวจสอบจาก cache / bot_sessions ก่อน
    if (!pendingPromptMessages.has(memberId)) await pendingPromptMessages.getOrRestore(memberId);
    if (pendingPromptMessages.has(memberId)) {
      const cached = pendingPromptMessages.get(memberId);
      targetChanId = cached.channelId;
      targetMsgId = cached.messageId;
      pendingPromptMessages.delete(memberId);
    }

    // ชั้นที่ 2: ดึงจาก Embed Footer ของการ์ดขออนุมัติที่ผู้บริหารกำลังกดปุ่ม
    if ((!targetChanId || !targetMsgId) && interaction?.message?.embeds?.[0]?.footer?.text) {
      const footerText = interaction.message.embeds[0].footer.text;
      const match = footerText.match(/\[msg:(\d+):(\d+)\]/);
      if (match) {
        targetChanId = match[1];
        targetMsgId = match[2];
      }
    }

    // ชั้นที่ 3: Fallback ค้นหาจาก Supabase crop_tokens
    if (!targetChanId || !targetMsgId) {
      try {
        const { data: tokenRow } = await supabase
          .from('crop_tokens')
          .select('source_image_url')
          .eq('token', `prompt_msg_${memberId}`)
          .maybeSingle();

        if (tokenRow?.source_image_url) {
          const match = tokenRow.source_image_url.match(/discord_prompt:(\d+):(\d+)/);
          if (match) {
            targetChanId = match[1];
            targetMsgId = match[2];
          }
        }

        if (!targetChanId || !targetMsgId) {
          const { data: normalTokens } = await supabase
            .from('crop_tokens')
            .select('source_image_url')
            .eq('member_id', memberId)
            .order('created_at', { ascending: false })
            .limit(1);

          if (normalTokens?.[0]?.source_image_url) {
            const matchMeta = normalTokens[0].source_image_url.match(/#discord_meta:(\d+):(\d+)/);
            if (matchMeta) {
              targetChanId = matchMeta[1];
              targetMsgId = matchMeta[2];
            }
          }
        }
      } catch (dbErr) {
        console.warn('[DELETE PROMPT DB LOOKUP ERROR]:', dbErr.message);
      }
    }

    // ดำเนินการลบข้อความเป้าหมายทันที
    if (targetChanId && targetMsgId) {
      const channel = await client.channels.fetch(targetChanId).catch(() => null);
      if (channel) {
        const msg = await channel.messages.fetch(targetMsgId).catch(() => null);
        if (msg) {
          await msg.delete().catch(delErr => console.warn('[DELETE PROMPT MSG ERROR]:', delErr.message));
          console.log(`[DELETE PROMPT] 🧹 ลบข้อความการ์ดยืนยัน ${targetMsgId} ในช่อง ${targetChanId} ของสมาชิก ${memberId} สำเร็จ`);
        }
      }
    }

    // ระบบเสริม: สแกนกวาดข้อความตกค้างของบอทที่ผูกกับผู้สมัครรายนี้ในห้องลงทะเบียน/อัปโหลดรูป
    const discordId = memberData?.discord_id || (interaction?.message?.embeds?.[0]?.description?.match(/<@(\d+)>/)?.[1]);
    if (discordId) {
      const verifyChanId = VERIFY_CHANNEL_ID || '1567570864835264542';
      const photoChanId = PHOTO_CHANNEL_ID || '1567570904094085180';
      const checkChannelIds = Array.from(new Set([targetChanId, verifyChanId, photoChanId, '1567570866663989389'].filter(Boolean)));

      for (const chId of checkChannelIds) {
        try {
          const ch = await client.channels.fetch(chId).catch(() => null);
          if (!ch || !ch.isTextBased()) continue;
          const messages = await ch.messages.fetch({ limit: 30 }).catch(() => null);
          if (!messages) continue;

          for (const [, m] of messages) {
            if (m.author?.id === client.user?.id) {
              const hasMention = m.content && m.content.includes(discordId);
              const isConfirmEmbed = m.embeds?.some(e =>
                (e.title && (e.title.includes('ยืนยันข้อมูลและส่งคำขอ') || e.title.includes('ตัดแต่งรูปถ่าย'))) ||
                (e.description && e.description.includes(discordId))
              );
              if (hasMention || isConfirmEmbed) {
                await m.delete().catch(() => {});
                console.log(`[CLEANUP PROMPT] 🧹 เก็บกวาดข้อความตกค้างของบอท ${m.id} ในช่อง ${chId} สำหรับสมาชิก <@${discordId}> สำเร็จ`);
              }
            }
          }
        } catch (scanErr) {
          console.warn('[CLEANUP PROMPT SCAN ERROR]:', scanErr.message);
        }
      }
    }
  } catch (err) {
    console.warn('[DELETE PROMPT OVERALL ERROR]:', err.message);
  }
}

/**
 * ✏️ สร้าง Modal สำหรับแก้ไขข้อมูลตัวอักษรของผู้สมัคร
 */
function buildRegistrationEditModal(member) {
  const modal = new ModalBuilder()
    .setCustomId(`modal_edit_reg_${member.id}`)
    .setTitle('✏️ แก้ไขข้อมูลผู้สมัคร');

  const nameInput = new TextInputBuilder()
    .setCustomId('input_name')
    .setLabel('ชื่อ-นามสกุล (มี นาย/นางสาว ติดชื่อ)')
    .setStyle(TextInputStyle.Short)
    .setValue(`${member.first_name} ${member.last_name}`)
    .setRequired(true);

  const nicknameInput = new TextInputBuilder()
    .setCustomId('input_nickname')
    .setLabel('ชื่อเล่น')
    .setStyle(TextInputStyle.Short)
    .setValue(member.nickname || '')
    .setRequired(true);

  const gradeInput = new TextInputBuilder()
    .setCustomId('input_grade')
    .setLabel('ระดับชั้น/ห้อง (เช่น 5/7, 4/10)')
    .setStyle(TextInputStyle.Short)
    .setValue(member.grade_class || '')
    .setRequired(true);

  const studentNoInput = new TextInputBuilder()
    .setCustomId('input_student_no')
    .setLabel('เลขที่')
    .setStyle(TextInputStyle.Short)
    .setValue(String(member.student_no || ''))
    .setRequired(true);

  const phoneInput = new TextInputBuilder()
    .setCustomId('input_phone')
    .setLabel('เบอร์โทรศัพท์')
    .setStyle(TextInputStyle.Short)
    .setValue(member.phone_number || '')
    .setRequired(true);

  modal.addComponents(
    new ActionRowBuilder().addComponents(nameInput),
    new ActionRowBuilder().addComponents(nicknameInput),
    new ActionRowBuilder().addComponents(gradeInput),
    new ActionRowBuilder().addComponents(studentNoInput),
    new ActionRowBuilder().addComponents(phoneInput)
  );

  return modal;
}

function getDutyRoles(dutyDay) {
  if (!dutyDay) return [];
  dutyDay = canonicalDutyDay(dutyDay);
  const roles = [];
  if (dutyDay.endsWith('S') && dutyDay !== 'S') {
    const baseDay = baseDutyDay(dutyDay);
    if (ROLE_IDS.DAYS[baseDay]) roles.push(ROLE_IDS.DAYS[baseDay]);
    if (ROLE_IDS.DAYS['S']) roles.push(ROLE_IDS.DAYS['S']);
  } else if (dutyDay === 'S') {
    if (ROLE_IDS.DAYS['S']) roles.push(ROLE_IDS.DAYS['S']);
  } else {
    if (ROLE_IDS.DAYS[dutyDay]) roles.push(ROLE_IDS.DAYS[dutyDay]);
  }
  return roles.filter(Boolean);
}

function resolveDutyDayForAppoint(currentDutyDay, targetShift) {
  currentDutyDay = canonicalDutyDay(currentDutyDay);
  targetShift = canonicalShiftCode(targetShift);
  if (!targetShift) return currentDutyDay;
  const isSpecialTarget = targetShift === 'S';
  const hasSpecial = currentDutyDay && (currentDutyDay.endsWith('S') || currentDutyDay === 'S');

  if (isSpecialTarget) {
    if (!currentDutyDay || currentDutyDay === 'S') return 'S';
    if (currentDutyDay.endsWith('S')) return currentDutyDay;
    return currentDutyDay === 'Th' ? 'ThS' : `${currentDutyDay}S`;
  } else {
    if (hasSpecial) {
      return targetShift === 'Th' ? 'ThS' : `${targetShift}S`;
    }
    return targetShift;
  }
}

const APPROVAL_CHANNEL_ID = process.env.APPROVAL_CHANNEL_ID;
const VERIFY_CHANNEL_ID = process.env.VERIFY_CHANNEL_ID || '1567570864835264542';
const PHOTO_CHANNEL_ID = process.env.PHOTO_CHANNEL_ID;
const ATTENDANCE_CHANNEL_ID = process.env.ATTENDANCE_CHANNEL_ID;
const PHOTO_VAULT_CHANNEL_NAME = '📸│คลังเก็บรูปสำรอง-bot';

/**
 * 📸 ค้นหาหรือสร้างช่องคลังเก็บรูปสำรองถาวร (เฉพาะบอทและแอดมินมองเห็น ป้องกันข้อมูลสูญหาย 100%)
 */
async function getOrCreatePhotoVaultChannel(guild) {
  if (!guild) return null;
  let ch = guild.channels.cache.find(c => 
    c.name === PHOTO_VAULT_CHANNEL_NAME || 
    c.name === 'คลังเก็บรูปสำรอง-bot' ||
    (c.name.includes('คลัง') && c.name.includes('รูป'))
  );
  if (!ch) {
    try {
      ch = await guild.channels.create({
        name: PHOTO_VAULT_CHANNEL_NAME,
        type: ChannelType.GuildText,
        topic: 'คลังเก็บรูปถ่ายโปรไฟล์และรูปทำบัตรสำรองถาวร (บอทและผู้ดูแลระบบเท่านั้น)',
        permissionOverwrites: [
          {
            id: guild.roles.everyone.id,
            deny: [PermissionsBitField.Flags.ViewChannel]
          },
          {
            id: guild.client.user.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.AttachFiles,
              PermissionsBitField.Flags.ReadMessageHistory,
              PermissionsBitField.Flags.EmbedLinks
            ]
          }
        ]
      });
      console.log(`[PHOTO-VAULT] 📸 สร้างห้องคลังรูปสำรองสำเร็จ: #${ch.name} (${ch.id})`);
    } catch (err) {
      console.error('[PHOTO-VAULT ERROR] ไม่สามารถสร้างห้องคลังรูปสำรอง:', err.message);
    }
  }
  return ch;
}

function getThaiDayOfWeek(date = new Date()) {
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok',
    weekday: 'short'
  }).format(date);
  const dayIndexMap = { 'Sun': 0, 'Mon': 1, 'Tue': 2, 'Wed': 3, 'Thu': 4, 'Fri': 5, 'Sat': 6 };
  return dayIndexMap[weekday] ?? 0;
}

/**
 * 📅 ดึงรหัสเวรที่ต้องปฏิบัติหน้าที่สำหรับวันนี้ (อิงเวลาประเทศไทย UTC+7 เสมอ)
 */
function getTodayDutyCodes(referenceDate = new Date()) {
  const dayNum = getThaiDayOfWeek(referenceDate);
  const dayMap = {
    1: ['M', 'MS', 'S'],
    2: ['T', 'TS', 'S'],
    3: ['W', 'WS', 'S'],
    4: ['Th', 'ThS', 'S'],
    5: ['F', 'FS', 'S']
  };
  return dayMap[dayNum] || [];
}

async function getNextAvailableDutyId(supabase, dutyDayPrefix) {
  const prefix = dutyDayPrefix || 'M';
  const { data } = await supabase
    .from('members')
    .select('duty_id')
    .in('duty_day', expandDutyDayAliases([prefix]))
    .eq('status', 'ACTIVE');

  const canonicalPrefix = canonicalDutyId(`${prefix}1`).replace(/1$/, '');
  const occupiedNumbers = new Set(
    (data || [])
      .map(row => parseInt(canonicalDutyId(row.duty_id)?.replace(canonicalPrefix, ''), 10))
      .filter(num => !isNaN(num))
  );

  let candidate = 1;
  while (occupiedNumbers.has(candidate)) {
    candidate++;
  }
  return `${prefix}${candidate}`;
}

  return {
    SETTINGS_FILE,
    getSettings,
    getAcademicPeriod,
    updateAcademicPeriod,
    updateSemester,
    getUploadDir,
    cleanGradeClass,
    cleanFullName,
    getBaseUrl,
    getWebDashboardUrl,
    buildBotServiceAuthHeaders,
    buildBodycamUploadUrl,
    buildPaginatedMemberSelectComponents,
    fetchActiveMemberOrWarn,
    getLeadershipRoleIdsForMember,
    getShiftLeader,
    memberBelongsToLeadershipShift,
    DAY_NAMES,
    getDayName,
    getShiftLabel,
    buildPrivateReviewCard,
    deleteRegistrationPromptMessage,
    buildRegistrationEditModal,
    getDutyRoles,
    resolveDutyDayForAppoint,
    APPROVAL_CHANNEL_ID,
    VERIFY_CHANNEL_ID,
    PHOTO_CHANNEL_ID,
    ATTENDANCE_CHANNEL_ID,
    PHOTO_VAULT_CHANNEL_NAME,
    getOrCreatePhotoVaultChannel,
    getThaiDayOfWeek,
    getTodayDutyCodes,
    getNextAvailableDutyId
  };
}

module.exports = { createHelpers };
