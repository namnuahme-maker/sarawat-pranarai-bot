function createPatrolHelpers(ctx) {
  const { client, supabase } = ctx;
  const {
    DAY_NAMES,
    getShiftLabel,
    findChannel,
    getLeadershipRoleIdsForMember
  } = ctx;
  const {
    inspectionDrafts,
    pendingApprovalMessages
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

function getDutyPeriodNow() {
  const now = new Date();
  const bkkHours = (now.getUTCHours() + 7) % 24;
  const bkkMinutes = now.getUTCMinutes();
  const totalMins = bkkHours * 60 + bkkMinutes;

  if (totalMins < 11 * 60) {
    return 'พักเช้า / ก่อนเข้าแถว';
  } else if (totalMins < 14 * 60 + 30) {
    return 'พักกลางวัน';
  } else {
    return 'เลิกเรียน / เย็น';
  }
}

function getInspectionDraft(userId) {
  let draft = inspectionDrafts.get(userId);
  if (!draft || (Date.now() - draft.updatedAt > 15 * 60 * 1000)) {
    draft = {
      target: null,
      period: getDutyPeriodNow(),
      partnerIds: [],
      partnersText: 'ปฏิบัติหน้าที่คนเดียว',
      updatedAt: Date.now()
    };
    inspectionDrafts.set(userId, draft);
  }
  return draft;
}

// สเตป 1: เลือกสถานที่
function buildStep1Panel(member, user) {
  const profilePhoto = member?.profile_image_url || 
                       member?.photo_url || 
                       member?.profile_photo_url || 
                       user?.displayAvatarURL?.({ dynamic: true, size: 512 }) ||
                       null;

  const officerName = member
    ? `[${member.duty_id || 'สารวัตร'}] ${member.first_name} (${member.nickname})`
    : (user?.username || 'สารวัตรนักเรียน');

  const embed = new EmbedBuilder()
    .setTitle('📋 ขออนุญาตออกตรวจพื้นที่ (ขั้นตอน 1/2)')
    .setDescription(
      `👮 **สารวัตรผู้ขอ:** **${officerName}**\n\n` +
      `📍 **กรุณาเลือกสถานที่ / จุดตรวจที่ต้องการออกตรวจ:**`
    )
    .setColor('#2980B9')
    .setFooter({ text: 'ขั้นตอนที่ 1 จาก 2 • แตะเลือกสถานที่' });

  if (profilePhoto) {
    embed.setThumbnail(profilePhoto);
  }

  // แถวเดียว 5 ปุ่มสถานที่ยอดนิยม
  const locRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_insp_loc_canteen')
      .setLabel('🍜 โรงอาหาร')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('btn_insp_loc_bldg3')
      .setLabel('🏢 หลังอาคาร 3')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('btn_insp_loc_coop')
      .setLabel('🏬 สหกรณ์')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('btn_insp_loc_toilet')
      .setLabel('🚻 บริเวณห้องน้ำ')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('btn_insp_loc_custom')
      .setLabel('✏️ อื่นๆ/ระบุเอง')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [locRow], ephemeral: true };
}

// สเตป 2: เลือกผู้ร่วมตรวจ (คนเดียว หรือ มีเพื่อน)
function buildStep2Panel(member, draft, user) {
  const profilePhoto = member?.profile_image_url || 
                       member?.photo_url || 
                       member?.profile_photo_url || 
                       user?.displayAvatarURL?.({ dynamic: true, size: 512 }) ||
                       null;

  const officerName = member
    ? `[${member.duty_id || 'สารวัตร'}] ${member.first_name} (${member.nickname})`
    : (user?.username || 'สารวัตรนักเรียน');

  const embed = new EmbedBuilder()
    .setTitle('📋 ขออนุญาตออกตรวจพื้นที่ (ขั้นตอน 2/2)')
    .setDescription(
      `👮 **สารวัตรผู้ขอ:** **${officerName}**\n` +
      `📍 **สถานที่ตรวจ:** **${draft.target}**\n\n` +
      `👥 **ต้องการออกตรวจคนเดียว หรือมีเพื่อนร่วมตรวจครับ?**`
    )
    .setColor('#2980B9')
    .setFooter({ text: 'ขั้นตอนที่ 2 จาก 2 • เลือกเพื่อนร่วมตรวจ' });

  if (profilePhoto) {
    embed.setThumbnail(profilePhoto);
  }

  const partnerRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_insp_partner_solo')
      .setLabel('👤 ออกตรวจคนเดียว')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('btn_insp_partner_pick')
      .setLabel('👥 มีเพื่อนร่วมตรวจ')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('btn_insp_back_step1')
      .setLabel('⬅️ เปลี่ยนสถานที่')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [partnerRow], ephemeral: true };
}

// สเตป 2.1: ถ้าเลือกมีเพื่อนร่วมตรวจ ให้เลือกจาก UserSelectMenu
function buildStep2WithFriendPanel(member, draft, user) {
  const profilePhoto = member?.profile_image_url || 
                       member?.photo_url || 
                       member?.profile_photo_url || 
                       user?.displayAvatarURL?.({ dynamic: true, size: 512 }) ||
                       null;

  const embed = new EmbedBuilder()
    .setTitle('👥 เลือกสารวัตรที่ร่วมออกตรวจ')
    .setDescription(
      `📍 **สถานที่ตรวจ:** **${draft.target}**\n\n` +
      `👇 **เลือกสารวัตรที่ร่วมตรวจจากเมนูด้านล่าง:**\n` +
      `*(เมื่อเลือกแล้ว ระบบจะสร้างเคสและดึงเพื่อนทุกคนเข้าห้องเธรดให้ทันที)*`
    )
    .setColor('#2980B9')
    .setFooter({ text: 'เลือกแท็กเพื่อนแล้วระบบจะเปิดห้องเคสทันที' });

  if (profilePhoto) {
    embed.setThumbnail(profilePhoto);
  }

  const userSelect = new UserSelectMenuBuilder()
    .setCustomId('select_insp_friends')
    .setPlaceholder('👥 เลือกเพื่อนสารวัตรที่ร่วมตรวจ (1-5 คน)')
    .setMinValues(1)
    .setMaxValues(5);

  const selectRow = new ActionRowBuilder().addComponents(userSelect);

  const backRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_insp_back_step2')
      .setLabel('⬅️ ย้อนกลับ')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [selectRow, backRow], ephemeral: true };
}


async function cleanUpPendingNotificationMessages(guild, caseId, currentInteraction = null) {
  if (!guild || !caseId) return;

  // 1. ลบจาก Cache / bot_sessions ทันทีหากมีข้อมูล
  const cached = pendingApprovalMessages.get(caseId) || await pendingApprovalMessages.getOrRestore(caseId);
  if (cached) {
    if (cached.leaderChannelId && cached.leaderMsgId) {
      const ch = guild.channels.cache.get(cached.leaderChannelId);
      if (ch && ch.isTextBased()) {
        await ch.messages.delete(cached.leaderMsgId).catch(() => {});
      }
    }
    if (cached.threadChannelId && cached.threadMsgId) {
      const ch = guild.channels.cache.get(cached.threadChannelId);
      if (ch && ch.isTextBased()) {
        await ch.messages.delete(cached.threadMsgId).catch(() => {});
      }
    }
    pendingApprovalMessages.delete(caseId);
  }

  // 2. หากการกดอนุมัติ/ปฏิเสธเกิดขึ้นที่ข้อความนั้น ให้ลบข้อความต้นทางทิ้ง
  if (currentInteraction && currentInteraction.message && currentInteraction.message.deletable) {
    await currentInteraction.message.delete().catch(() => {});
  }

  // 3. กวาดล้างข้อความแจ้งเตือนที่ยังค้างอยู่ในห้องประชุมหัวหน้าและห้องผู้นำ (Failsafe Guarantee)
  const leaderChannels = [
    findChannel(guild, '👑│ห้องประชุมหัวหน้า'),
    findChannel(guild, 'ห้องประชุมหัวหน้า'),
    findChannel(guild, '👑│ผู้นำ-all-in-one'),
    findChannel(guild, '📁│ติดตามและปิดคดี')
  ].filter(Boolean);

  for (const ch of leaderChannels) {
    if (!ch || !ch.isTextBased()) continue;
    try {
      const fetched = await ch.messages.fetch({ limit: 40 }).catch(() => null);
      if (!fetched) continue;

      for (const msg of fetched.values()) {
        const matchesCase =
          (msg.content && msg.content.includes(caseId)) ||
          (msg.embeds && msg.embeds.some(e =>
            (e.title && e.title.includes(caseId)) ||
            (e.footer?.text && e.footer.text.includes(caseId)) ||
            (e.description && e.description.includes(caseId))
          )) ||
          (msg.components && msg.components.some(row =>
            row.components.some(c => c.customId && c.customId.includes(caseId))
          ));

        if (matchesCase) {
          const isPending = msg.components?.some(row =>
            row.components.some(c =>
              c.customId?.includes('btn_approve_') ||
              c.customId?.includes('btn_reject_')
            )
          ) || (msg.content && msg.content.includes('แจ้งเตือนหัวหน้า'));

          if (isPending && msg.deletable) {
            await msg.delete().catch(() => {});
          }
        }
      }
    } catch (e) {
      console.warn('[CLEANUP NOTIFICATION NOTICE]:', e?.message);
    }
  }
}

async function purgeResolvedNotificationMessages(guild) {
  if (!guild) return;
  const leaderChannels = [
    findChannel(guild, '👑│ห้องประชุมหัวหน้า'),
    findChannel(guild, 'ห้องประชุมหัวหน้า'),
    findChannel(guild, '👑│ผู้นำ-all-in-one')
  ].filter(Boolean);

  for (const ch of leaderChannels) {
    if (!ch || !ch.isTextBased()) continue;
    try {
      const fetched = await ch.messages.fetch({ limit: 50 }).catch(() => null);
      if (!fetched) continue;

      for (const msg of fetched.values()) {
        const fullText = (msg.content || '') + ' ' + (msg.embeds?.[0]?.title || '') + ' ' + (msg.embeds?.[0]?.footer?.text || '') + ' ' + (msg.embeds?.[0]?.description || '');
        const match = fullText.match(/(INSP-\d+|CASE-\d+)/);
        if (match) {
          const cId = match[1];
          const { data: c } = await supabase.from('cases').select('status').eq('case_id', cId).maybeSingle();
          if (c && (c.status === 'IN_PROGRESS' || c.status === 'RESOLVED' || c.status === 'REJECTED' || c.status === 'APPROVED')) {
            const hasButtons = msg.components?.some(row =>
              row.components.some(c => c.customId?.includes('btn_approve_') || c.customId?.includes('btn_reject_'))
            );
            if (hasButtons || msg.content?.includes('แจ้งเตือนหัวหน้า')) {
              await msg.delete().catch(() => {});
              console.log(`[PURGE LINGERING] Automatically deleted resolved notification for ${cId} from ${ch.name}`);
            }
          }
        }
      }
    } catch (e) {
      console.warn('[PURGE LINGERING NOTICE]:', e?.message);
    }
  }
}

async function createInspectionTicket(interaction, { target, period, officers, partnerIds = [], member }) {
  const caseId = 'INSP-' + Math.floor(1000 + Math.random() * 9000);

  const officerName = member
    ? `[${member.duty_id || 'สารวัตร'}] ${member.first_name} (${member.nickname})`
    : (interaction.member?.displayName || interaction.user.username);

  const profilePhoto = member?.profile_image_url || 
                       member?.photo_url || 
                       member?.profile_photo_url || 
                       interaction.user.displayAvatarURL({ dynamic: true, size: 512 });

  // บันทึกลง Supabase cases table
  await supabase.from('cases').insert({
    case_id: caseId,
    reporter_email: member?.email || `${interaction.user.id}@discord.local`,
    reporter_name: officerName,
    incident_date_time: new Date().toISOString(),
    location: target,
    category: 'ขอออกตรวจพื้นที่',
    description: `[ปฏิบัติการขอออกตรวจพื้นที่]\nจุดตรวจ: ${target}\nช่วงเวลา: ${period}\nผู้ร่วมตรวจ: ${officers}\nผู้ขอ: ${officerName} (<@${interaction.user.id}>)`,
    status: 'PATROL_WAITING_PHOTO',
    assigned_duty_day: member?.duty_day || null,
    assigned_officer_id: member?.id || null,
    resolution_notes: `[เริ่มเคสออกตรวจ]: จุดตรวจ ${target} (${period}) โดย ${officerName}`
  });

  const guild = interaction.guild;
  const chIncident = findChannel(guild, '📁│ติดตามและปิดคดี') ||
                     findChannel(guild, '🚨│แจ้งเหตุใหม่-google-form') ||
                     findChannel(guild, 'แจ้งเหตุใหม่') ||
                     findChannel(guild, '👑│ผู้นำ-all-in-one') ||
                     interaction.channel;

  const rootEmbed = new EmbedBuilder()
    .setTitle(`🚨 [เคสขอออกตรวจ] ${target} (${caseId})`)
    .setAuthor({ name: `สารวัตรผู้ขอออกตรวจ: ${officerName}`, iconURL: profilePhoto })
    .setThumbnail(profilePhoto)
    .setDescription(
      `👮 **สารวัตรผู้ขอออกตรวจ:** ${officerName} (<@${interaction.user.id}>)\n` +
      `📍 **จุดตรวจ:** **${target}**\n` +
      `⏰ **ช่วงเวลา:** **${period}**\n` +
      `👥 **ผู้ร่วมตรวจ:** ${officers}\n` +
      `📊 **สถานะ:** 🟡 กำลังรอส่งภาพหลักฐานการเข้าพื้นที่\n\n` +
      `*(ห้องเคสสำหรับส่งภาพและดำเนินภารกิจได้เปิดไว้ในเธรดด้านล่างแล้ว)*`
    )
    .setColor('#F39C12')
    .setFooter({ text: `INSPECTION TICKET • ${caseId}` })
    .setTimestamp();

  let thread = null;
  if (chIncident && chIncident.isTextBased()) {
    const rootMsg = await chIncident.send({ embeds: [rootEmbed] }).catch(() => null);
    if (rootMsg) {
      const safeTarget = target.replace(/[^\u0E00-\u0E7Fa-zA-Z0-9_-]/g, '').slice(0, 15);
      thread = await rootMsg.startThread({
        name: `🎫│ตรวจ-${safeTarget || 'พื้นที่'}-${caseId}`,
        autoArchiveDuration: 1440
      }).catch(() => null);

      if (thread) {
        await thread.members.add(interaction.user.id).catch(() => {});
        if (partnerIds && Array.isArray(partnerIds)) {
          for (const pid of partnerIds) {
            await thread.members.add(pid).catch(() => {});
          }
        }

        // ส่งข้อความขนาดใหญ่ในห้อง Ticket เธรด
        await thread.send({
          content:
            `# 🚨 ปฏิบัติการขอออกตรวจพื้นที่: ${target}\n` +
            `### 🎫 รหัสเคส: \`${caseId}\`\n\n` +
            `👮 **สารวัตรรับผิดชอบ:** <@${interaction.user.id}> (${officerName})\n` +
            `📍 **จุดตรวจ:** **${target}**\n` +
            `⏰ **ช่วงเวลา:** **${period}**\n` +
            `👥 **ผู้ร่วมตรวจ:** ${officers}\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `# 📸 กรุณาส่งรูปภาพหลักฐานการเข้าพื้นที่\n` +
            `> ให้สารวัตรถ่ายภาพจุดตรวจหรือภาพขณะเข้าพื้นที่ แล้วส่งรูปลงในเธรดนี้ได้เลยครับ\n` +
            `> **เมื่อส่งภาพแล้ว บอทจะส่งสัญญาณขออนุมัติให้หัวหน้าตรวจเช็กทันที!**\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━`
        }).catch(() => {});
      }
    }
  }

  const responsePayload = {
    content:
      `# ✅ เปิดห้องเคสขอออกตรวจเรียบร้อยแล้ว!\n` +
      `- **รหัสเคส:** \`${caseId}\`\n` +
      `- **จุดตรวจ:** **${target}**\n` +
      `- **ช่วงเวลา:** ${period}\n` +
      `- **ผู้ร่วมตรวจ:** ${officers}\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      (thread ? `👉 **กดเข้าไปที่ห้องเคสได้ทันที:** <#${thread.id}>\n` : '') +
      `กรุณาส่งภาพถ่ายหลักฐานการเข้าพื้นที่ในห้องเคสเพื่อเริ่มปฏิบัติการครับ`,
    embeds: [],
    components: []
  };

  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(responsePayload);
  } else {
    await interaction.reply({ ...responsePayload, ephemeral: true });
  }
}

function buildPreApprovalEmbed(member, photoUrl, cropUrl) {
  const isTeacher = member.role === 'TEACHER';
  const isCropped = !!(member.photo_cropped_at);
  const isSpecial = member.duty_day && member.duty_day.endsWith('S');
  const weekday = member.duty_day ? baseDutyDay(member.duty_day) : 'M';
  const weekdayName = DAY_NAMES[weekday] || weekday;
  const shiftLabel = isTeacher ? '👨‍🏫 ครูที่ปรึกษา (ทุกวัน/ทุกผลัด)' : getShiftLabel(member.duty_day);

  const fields = [
    { name: '👤 ชื่อ-นามสกุล', value: `\`${member.first_name} ${member.last_name}\``, inline: true },
    { name: '🏷️ ชื่อเล่น', value: `\`${member.nickname || '-'}\``, inline: true }
  ];

  if (isTeacher) {
    fields.push({ name: '🏫 กลุ่มสาระ/สังกัด', value: `\`${member.grade_class || 'กลุ่มสาระการเรียนรู้'}\``, inline: true });
    fields.push({ name: '📞 เบอร์โทรศัพท์', value: `\`${member.phone_number || '-'}\``, inline: true });
    fields.push({ name: '🎖️ ตำแหน่ง / หน้าที่', value: '**👨‍🏫 ครูที่ปรึกษางานสารวัตร**', inline: true });
  } else {
    fields.push({ name: '🏫 ชั้น / เลขที่', value: `ม.\`${member.grade_class || '-'}\` เลขที่ \`#${member.student_no || '-'}\``, inline: true });
    fields.push({ name: '📞 เบอร์โทรศัพท์', value: `\`${member.phone_number || '-'}\``, inline: true });
    fields.push({ name: '📅 วันปฏิบัติหน้าที่', value: `วัน${weekdayName} (\`${weekday}\`)`, inline: true });
    fields.push({ name: '🏷️ ผลัดเวรสุทธิ', value: `**${shiftLabel}** ${isSpecial ? '⭐' : ''}`, inline: true });
  }

  fields.push({
    name: '📸 สถานะรูปถ่าย',
    value: isCropped
      ? '✅ **ปรับแต่ง/ครอปรูปขนาด 1 นิ้ว เรียบร้อยแล้ว** (มาตรฐานรูปหน้าปกเอกสาร พร้อมจัดทำบัตรดิจิทัล 3D)'
      : '⚠️ **รูปถ่ายต้นฉบับ (ยังไม่ได้ครอป 1 นิ้ว)** — แนะนำให้กดปุ่มครอปรูปบนเว็บเพื่อความสวยงามเหมือนหน้าปกเอกสาร',
    inline: false
  });

  const embed = new EmbedBuilder()
    .setTitle(isTeacher ? '👨‍🏫 ตรวจสอบข้อมูลการลงทะเบียนครูที่ปรึกษา [ก่อนส่งขออนุมัติ]' : '🛡️ ตรวจสอบข้อมูลการลงทะเบียนสารวัตร [ก่อนส่งขออนุมัติ]')
    .setDescription(
      `สวัสดีครับ ${isTeacher ? 'อาจารย์' : 'คุณ'} **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
      `โปรดตรวจสอบข้อมูลส่วนตัวและรูปถ่ายทำบัตรของคุณด้านล่างให้ถูกต้องครบถ้วน:\n\n` +
      `• **หากข้อมูลและรูปถูกต้องแล้ว:** กด **"✅ ยืนยันข้อมูล & ส่งขออนุมัติ"**\n` +
      `• **หากเพิ่งตัดต่อ/ครอปรูปบนเว็บมา:** กด **"🔄 รีเฟรชรูปภาพ"** เพื่อดึงรูปใหม่ทันที\n` +
      `• **หากต้องการปรับตำแหน่งรูป:** กด **"🔲 ปรับแต่ง/ครอปรูปบนเว็บ"** (ขนาด 1 นิ้ว)`
    )
    .addFields(fields)
    .setImage(photoUrl)
    .setColor(isTeacher ? '#F1C40F' : (isCropped ? '#2ECC71' : '#3498DB'))
    .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์ (ข้อความนี้เห็นเฉพาะคุณ)' })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn_confirm_photo_${member.id}`)
      .setLabel('✅ ยืนยันข้อมูล & ส่งขออนุมัติ')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setLabel('🔲 ปรับแต่ง/ครอปรูปบนเว็บ')
      .setStyle(ButtonStyle.Link)
      .setURL(cropUrl),
    new ButtonBuilder()
      .setCustomId(`btn_refresh_photo_${member.id}`)
      .setLabel('🔄 รีเฟรชรูปภาพ')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`btn_reupload_photo_${member.id}`)
      .setLabel('❌ เปลี่ยนรูปใหม่')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, row };
}

  return {
    getDutyPeriodNow,
    getInspectionDraft,
    buildStep1Panel,
    buildStep2Panel,
    buildStep2WithFriendPanel,
    cleanUpPendingNotificationMessages,
    purgeResolvedNotificationMessages,
    createInspectionTicket,
    buildPreApprovalEmbed
  };
}

module.exports = { createPatrolHelpers };
