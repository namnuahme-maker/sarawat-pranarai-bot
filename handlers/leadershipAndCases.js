const fs = require('fs');
const path = require('path');

async function handleLeadershipAndCasesInteractions(interaction, ctx) {
  const { client, supabase, botRoot, uploadToGoogleDrive, analyzeLostItemImage, logError, logWarn, UNHANDLED } = ctx;
  const {
    tempAttendanceSheets,
    pendingPhotoUploads,
    pendingPhotoConfirmations,
    activeServicePhotoSessions,
    pendingPromptMessages,
    pendingLostReports,
    inspectionDrafts,
    pendingApprovalMessages
  } = ctx.maps;
  const {
    getSettings,
    getAcademicPeriod,
    updateAcademicPeriod,
    updateSemester,
    storeTempAttendanceSheet,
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
    getOrCreatePhotoVaultChannel,
    getNextAvailableDutyId,
    findChannel,
    sendInspectorServicePanel,
    syncAllMemberRoles,
    ensureInspectorChannelAccess,
    refreshAllChannelsAndPanels,
    getOrCreateLogChannel,
    sendBotActionLog,
    broadcastConsolidatedShiftLeaveCard,
    sendDailyDutyReminders,
    runSystemDiagnostics,
    executeDDay,
    executeKillFile,
    executePurgeSystemData,
    DATA_CATEGORIES,
    getCategoryCount,
    executeDeleteCategory,
    buildDataManagerPanelEmbed,
    buildDataManagerComponents,
    buildDataManagerConfirmEmbed,
    buildDataManagerConfirmButtons,
    executeDemoteLeader,
    executeDismissMember,
    handleOpenDemoteMenu,
    renderDemoteLevelSelection,
    buildLostDraftEmbed,
    buildLostDraftButtons,
    finalizeAndSaveLostItem,
    showDutySelection,
    getDutyPeriodNow,
    getInspectionDraft,
    buildStep1Panel,
    buildStep2Panel,
    buildStep2WithFriendPanel,
    cleanUpPendingNotificationMessages,
    createInspectionTicket,
    buildPreApprovalEmbed,
    generateAttendanceSheetHTML,
    generateCombinedAttendanceSheetHTML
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

    if (interaction.isButton() && interaction.customId === 'btn_run_diagnostics') {
      await interaction.deferReply({ ephemeral: true });
      const report = await runSystemDiagnostics(interaction.guild);
      const embed = new EmbedBuilder()
        .setTitle('🛠️ SARAWAT-BOT SYSTEM DIAGNOSTIC REPORT')
        .setDescription(`ผลการตรวจสอบความพร้อมทุกฟีเจอร์ของระบบสารวัตรนักเรียน\nเซิร์ฟเวอร์: **${report.guild}** • ผลลัพธ์: ${report.overallSuccess ? '🟢 **ผ่านทั้งหมด (ALL SYSTEMS GO)**' : '🟡 **พบข้อควรระวัง/ไม่สมบูรณ์**'}`)
        .setColor(report.overallSuccess ? '#2ECC71' : '#F39C12')
        .setFooter({ text: 'SARAWAT DIAGNOSTIC SUITE • โรงเรียนพระนารายณ์' })
        .setTimestamp();

      report.checks.forEach(c => {
        embed.addFields({
          name: `${c.pass ? '✅' : '❌'} ${c.category}`,
          value: c.detail,
          inline: false
        });
      });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('btn_test_reminder_dryrun')
          .setLabel('🔔 ทดสอบแจ้งเตือนเวร (Dry-run)')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('btn_test_refresh_panels')
          .setLabel('🔄 รีเฟรชทุกช่องระบบ')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.editReply({ embeds: [embed], components: [row] });
      return;
    }

    // 🔄 ปุ่มรีเฟรชยอดการลาเวรประจำผลัดแบบ Realtime
    if (interaction.isButton() && interaction.customId.startsWith('btn_refresh_shift_leaves_')) {
      await interaction.deferReply({ ephemeral: true });
      const shiftDay = interaction.customId.replace('btn_refresh_shift_leaves_', '');
      const targetGuild = interaction.guild || client.guilds.cache.get(process.env.GUILD_ID) || client.guilds.cache.first();
      const res = await broadcastConsolidatedShiftLeaveCard(targetGuild, shiftDay, null, `👮 คุณ${interaction.member?.displayName || interaction.user.username} (กดรีเฟรช)`);
      await interaction.editReply({
        content: `✅ รีเฟรชยอดการลาเวรประจำผลัด **${shiftDay}** แบบ Realtime เรียบร้อยแล้ว!\n• กำลังพลทั้งหมด: ${res.total} นาย\n• ขอลา: ${res.leaveCount} นาย\n• พร้อมเข้าเวร: ${res.onDutyCount} นาย (${res.readinessPct}%)`
      });
      return;
    }

    // 📨 ปุ่มทดสอบส่งการ์ดแจ้งเตือนเวรเข้า DM ของฉัน
    if (interaction.isButton() && interaction.customId === 'btn_test_reminder_self') {
      await interaction.deferReply({ ephemeral: true });
      const { data: callerMember } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const sampleMember = callerMember || {
        id: 'sample-test-id',
        nickname: interaction.user.username,
        first_name: interaction.user.username,
        last_name: '(ทดสอบระบบ)',
        duty_id: 'TEST-01',
        duty_day: 'TS'
      };

      const todayThaiDate = new Date().toLocaleDateString('th-TH', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: 'Asia/Bangkok'
      });
      const baseDay = baseDutyDay(sampleMember.duty_day);
      const shiftLabel = getShiftLabel(sampleMember.duty_day);

      const sampleEmbed = new EmbedBuilder()
        .setTitle('🔔 [ทดสอบ] แจ้งเตือนเวรสารวัตรนักเรียนประจำวัน')
        .setDescription(
          `# ☀️ วันนี้เป็นเวรปฏิบัติหน้าที่ของคุณ! (ข้อความทดสอบ)\n\n` +
          `### 👮 [${sampleMember.duty_id}] คุณ${sampleMember.nickname} (${sampleMember.first_name} ${sampleMember.last_name})\n` +
          `📅 **ประจำวัน:** **${todayThaiDate}** (${shiftLabel})\n` +
          `⏰ **ข้อปฏิบัติ:** สวมปลอกแขน/เครื่องแบบสารวัตร และเข้าประจำจุดตรวจตามเวลา\n\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `### ⚠️ หากติดภารกิจและต้องการลาเวร\n` +
          `กดปุ่ม **"📝 ขอลาเวรวันนี้"** ด้านล่างได้ทันทีเพื่อเลือกประเภทการลาและระบุหมายเหตุ`
        )
        .setColor('#F39C12')
        .setFooter({ text: `[โหมดทดสอบ] เวร${DAY_NAMES[baseDay] || sampleMember.duty_day} • กลุ่มงานสารวัตรนักเรียน` })
        .setTimestamp();

      const sampleRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_dm_quick_leave_${sampleMember.id}`)
          .setLabel('📝 ขอลาเวรวันนี้ (ทดสอบกดได้)')
          .setStyle(ButtonStyle.Danger)
      );

      try {
        await interaction.user.send({ embeds: [sampleEmbed], components: [sampleRow] });
        await sendBotActionLog(interaction.guild, {
          title: '🧪 [ทดสอบแจ้งเตือนเวร] ส่งตัวอย่างเข้า DM ผู้สั่งการ',
          description: 'ผู้ดูแลระบบได้ทำการทดสอบส่งการ์ดแจ้งเตือนเวรประจำวันเข้าสู่ DM ส่วนตัวเพื่อตรวจสอบความเรียบร้อย',
          color: '#3498DB',
          actor: `👮 คุณ${interaction.member?.displayName || interaction.user.username}`,
          fields: [
            { name: '👤 ผู้รับการทดสอบ', value: `<@${interaction.user.id}> (${interaction.user.tag})`, inline: true },
            { name: '🏷️ ผลัดเวรตัวอย่าง', value: `${shiftLabel}`, inline: true }
          ]
        });
        await interaction.editReply({
          content: `✅ ส่งตัวอย่างการ์ดแจ้งเตือนเวรเข้าสู่ DM ของคุณ (<@${interaction.user.id}>) เรียบร้อยแล้ว! ตรวจสอบกล่องข้อความส่วนตัวได้เลยครับ`
        });
      } catch (dmErr) {
        await interaction.editReply({
          content: '⚠️ ไม่สามารถส่งข้อความเข้า DM ของคุณได้ กรุณาเปิดการตั้งค่า "Allow direct messages from server members" ใน Discord ครับ'
        });
      }
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_test_reminder_dryrun') {
      await interaction.deferReply({ ephemeral: true });
      const res = await sendDailyDutyReminders(interaction.guild, { dryRun: true });
      await interaction.editReply({
        content: `🧪 **ผลการจำลองแจ้งเตือนเวร (Dry-run):**\n• รหัสเวรเป้าหมาย: ${res.codes?.join(', ') || '-'}\n• พบสารวัตรที่มีเวร: ${res.count || 0} นาย\n• ไม่ได้ส่งข้อความจริงไปยังผู้ใช้ (โหมดทดสอบ ปลอดภัย 100%)`
      });
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_test_refresh_panels') {
      await interaction.deferReply({ ephemeral: true });
      const res = await refreshAllChannelsAndPanels(interaction.guild, { purge: true });
      await interaction.editReply({
        content: `✅ รีเฟรชและเคลียร์ห้องฟีเจอร์สำเร็จทั้งหมด ${res.count || 0} ห้องเรียบร้อยแล้ว!`
      });
      return;
    }

    // 6. Member Inspector
    if (interaction.isButton() && (interaction.customId === 'btn_inspect_roster' || /^btn_page_inspect_\d+$/.test(interaction.customId))) {
      if (interaction.customId.startsWith('btn_page_inspect_')) await interaction.deferUpdate(); else await interaction.deferReply({ ephemeral: true });

      const { data: members, error } = await supabase
        .from('members')
        .select('*')
        .eq('status', 'ACTIVE')
        .order('duty_day', { ascending: true })
        .order('duty_id', { ascending: true });

      if (error) throw error;

      const { data: leadershipAssignments, error: leadershipError } = await supabase
        .from('shift_leadership').select('member_id, shift_code, position');
      if (leadershipError) throw leadershipError;

      const grouped = { 'M': [], 'T': [], 'W': [], 'Th': [], 'F': [], 'S': [] };
      members.forEach(m => {
        const base = baseDutyDay(m.duty_day);
        if (base && grouped[base] && !grouped[base].includes(m)) grouped[base].push(m);
        if (m.duty_day && m.duty_day !== 'S' && /S$/.test(m.duty_day) && !grouped.S.includes(m)) grouped.S.push(m);
      });

      let previewText = '📋 **พรีวิวรายชื่อสารวัตรนักเรียนทั้งหมด (แยกตามเวร):**\n';
      for (const [dayCode, dayMembers] of Object.entries(grouped)) {
        previewText += `\n**${DAY_NAMES[dayCode]} (${dayCode}):**\n`;
        if (dayMembers.length === 0) {
          previewText += '  _(ยังไม่มีสมาชิก)_\n';
        } else {
          previewText += dayMembers
            .map(m => {
              const assignment = leadershipAssignments.find(a => a.member_id === m.id && canonicalShiftCode(a.shift_code) === dayCode);
              const roleTag = assignment?.position === 'HEAD' ? ' 👑(หัวหน้าเวร)' : (assignment?.position === 'DEPUTY' ? ' 🎖️(รอง)' : '');
              return `  • **[${m.duty_id || 'รอรหัส'}]** ${m.nickname} (${m.first_name} ${m.last_name})${roleTag}`;
            })
            .join('\n') + '\n';
        }
      }

      const inspectPageMatch = interaction.customId?.match(/^btn_page_inspect_(\d+)$/);
      const inspectPage = inspectPageMatch ? parseInt(inspectPageMatch[1], 10) : 0;
      const inspectRows = buildPaginatedMemberSelectComponents({
        members,
        page: inspectPage,
        customId: 'select_inspect_member_detail',
        placeholder: '🔍 เลือกสารวัตรที่ต้องการดูรายละเอียดและบัตรประจำตัว',
        pageCustomIdPrefix: 'btn_page_inspect',
        formatOption: (m) => ({
          label: `[${m.duty_id || '-'}] ${m.nickname} (${m.first_name} ${m.last_name})`.slice(0, 100),
          description: `${getShiftLabel(m.duty_day)} | ชั้น ${m.grade_class || '-'} | โทร: ${m.phone_number || '-'}`.slice(0, 100),
          value: m.id
        })
      });
      await interaction.editReply({ content: previewText, components: inspectRows });
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId === 'select_inspect_member_detail') {
      await interaction.deferUpdate();
      const memberId = interaction.values[0];

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      const { data: leaves } = await supabase.from('leave_requests').select('*').eq('member_id', memberId);

      const leaveCount = leaves ? leaves.length : 0;
      const recentLeaves = (leaves || [])
        .slice(-3)
        .map(l => `• ${l.leave_date} (${l.leave_type}): ${l.reason}`)
        .join('\n') || 'ยังไม่มีประวัติการลา';

      const { data: memberLeadership } = await supabase.from('shift_leadership').select('shift_code, position').eq('member_id', memberId);
      const shiftRoleThai = (memberLeadership || []).map(a => `${a.position === 'HEAD' ? '👑 หัวหน้า' : '🎖️ รอง'} (${canonicalShiftCode(a.shift_code)})`).join(' • ') || 'สารวัตรประจำเวร';
      const mainRoleThai = member.role === 'PRESIDENT' ? '👑 ประธานสารวัตร' : (member.role === 'VICE_PRESIDENT' ? '🎖️ รองประธานสารวัตร' : 'สมาชิก');

      const profileEmbed = new EmbedBuilder()
        .setTitle(`🛡️ ข้อมูลสารวัตรนักเรียน: [${member.duty_id || '-'}] ${member.nickname}`)
        .setColor('#2ECC71')
        .addFields(
          { name: '👤 ชื่อ-นามสกุล', value: `${member.first_name} ${member.last_name} (${member.nickname})`, inline: true },
          { name: '🆔 รหัสประจำเวร', value: `\`${member.duty_id || '-'}\``, inline: true },
          { name: '📅 เวรประจำวัน', value: getShiftLabel(member.duty_day), inline: true },
          { name: '🏫 ระดับชั้น / เลขที่', value: `ชั้น ${member.grade_class} เลขที่ ${member.student_no}`, inline: true },
          { name: '📞 เบอร์โทรศัพท์', value: `**${member.phone_number || 'ไม่ได้ระบุ'}**`, inline: true },
          { name: '🎖️ บทบาท / หน้าที่', value: `${mainRoleThai} | ${shiftRoleThai}`, inline: true },
          { name: '💬 บัญชี Discord', value: member.discord_id ? `<@${member.discord_id}>` : 'ยังไม่ได้เชื่อมต่อ', inline: true },
          { name: '📊 สถิติการลาเวร', value: `เคยขอลา ${leaveCount} ครั้ง`, inline: true },
          { name: '📝 ประวัติการลาล่าสุด', value: recentLeaves, inline: false }
        )
        .setFooter({ text: 'ศูนย์ข้อมูลสารวัตรนักเรียน โรงเรียนพระนารายณ์' });

      if (member.profile_image_url) {
        profileEmbed.setThumbnail(member.profile_image_url);
      }

      const editRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_edit_profile_${member.id}`)
          .setLabel('✏️ แก้ไขข้อมูล')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`btn_promote_${member.id}`)
          .setLabel('👑 แต่งตั้งตำแหน่ง')
          .setStyle(ButtonStyle.Success)
      );

      await interaction.followUp({
        embeds: [profileEmbed],
        components: [editRow],
        ephemeral: true
      });
      return;
    }
    // 7. แก้ไขข้อมูลส่วนบุคคล
    if (interaction.isButton() && interaction.customId.startsWith('btn_edit_profile_')) {
      const memberId = interaction.customId.replace('btn_edit_profile_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

      const isOwner = member.discord_id === interaction.user.id;
      const isLeadership = interaction.member.permissions.has(PermissionsBitField.Flags.Administrator) ||
                           (ROLE_IDS.ADMIN && interaction.member.roles.cache.has(ROLE_IDS.ADMIN)) ||
                           interaction.member.roles.cache.has(ROLE_IDS.PRESIDENT) ||
                           interaction.member.roles.cache.has(ROLE_IDS.VICE_PRESIDENT);

      if (!isOwner && !isLeadership) {
        await interaction.reply({
          content: '⛔ **ปฏิเสธการเข้าถึง:** คุณไม่มีสิทธิ์แก้ไขข้อมูลของสมาชิกท่านนี้ (อนุญาตเฉพาะเจ้าของข้อมูลหรือคณะผู้บริหารเท่านั้น)',
          ephemeral: true
        });
        return;
      }

      const editModal = new ModalBuilder()
        .setCustomId(`modal_submit_edit_${member.id}`)
        .setTitle(`✏️ แก้ไขข้อมูล [${member.duty_id || member.nickname}]`);

      const nameInput = new TextInputBuilder()
        .setCustomId('edit_full_name')
        .setLabel('ชื่อจริง-นามสกุล (มี นาย/นาง/นางสาว ติดชื่อ)')
        .setPlaceholder('เช่น นายสมชาย ใจดี หรือ นางสาวสมหญิง รักเรียน')
        .setValue(`${member.first_name} ${member.last_name}`)
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const nicknameInput = new TextInputBuilder()
        .setCustomId('edit_nickname')
        .setLabel('ชื่อเล่น')
        .setValue(member.nickname)
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const classInput = new TextInputBuilder()
        .setCustomId('edit_class')
        .setLabel('ระดับชั้น (เช่น 6/7, 4/10 ไม่ต้องใส่ ม.)')
        .setPlaceholder('เช่น 6/7, 4/10, 5/2 (ห้ามใส่ ม.)')
        .setValue(cleanGradeClass(member.grade_class))
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const noInput = new TextInputBuilder()
        .setCustomId('edit_no')
        .setLabel('เลขที่')
        .setValue(String(member.student_no))
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const phoneInput = new TextInputBuilder()
        .setCustomId('edit_phone')
        .setLabel('เบอร์โทรศัพท์')
        .setValue(member.phone_number || '')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      editModal.addComponents(
        new ActionRowBuilder().addComponents(nameInput),
        new ActionRowBuilder().addComponents(nicknameInput),
        new ActionRowBuilder().addComponents(classInput),
        new ActionRowBuilder().addComponents(noInput),
        new ActionRowBuilder().addComponents(phoneInput)
      );

      await interaction.showModal(editModal);
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_submit_edit_')) {
      await interaction.deferReply({ ephemeral: true });
      const memberId = interaction.customId.replace('modal_submit_edit_', '');

      const rawFullName = interaction.fields.getTextInputValue('edit_full_name').trim();
      const nickname = interaction.fields.getTextInputValue('edit_nickname').trim();
      const rawClass = interaction.fields.getTextInputValue('edit_class').trim();
      const studentNo = parseInt(interaction.fields.getTextInputValue('edit_no').trim(), 10) || 0;
      const phone = interaction.fields.getTextInputValue('edit_phone').trim();

      // 1. ตรวจสอบและจัดระเบียบคำนำหน้าชื่อจริง (ต้องมี นาย / นาง / นางสาว ติดกับชื่อจริงเลย)
      const cleanedFullName = cleanFullName(rawFullName);
      if (!/^(นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)/.test(cleanedFullName)) {
        await interaction.editReply({
          content: '❌ **ข้อมูลชื่อจริงไม่ถูกต้อง:** ต้องขึ้นต้นด้วยคำนำหน้า **นาย**, **นาง** หรือ **นางสาว** ติดกับชื่อจริงเลย\n*(ตัวอย่างที่ถูกต้อง: `นายสมชาย ใจดี` หรือ `นางสาวสมหญิง รักเรียน`)*'
        });
        return;
      }

      // 2. จัดรูปแบบระดับชั้น (ตัด "ม." ออก เอาเฉพาะ เลข/เลข เช่น 6/7, 4/10)
      const cleanedGradeClass = cleanGradeClass(rawClass);
      if (!cleanedGradeClass || !/^[1-6]\/[0-9]+$/.test(cleanedGradeClass)) {
        await interaction.editReply({
          content: '❌ **ข้อมูลระดับชั้นไม่ถูกต้อง:** กรุณาระบุเฉพาะเลขชั้น/ห้อง เช่น `6/7`, `4/10`, `5/2` *(ไม่ต้องใส่ "ม.")*'
        });
        return;
      }

      const nameParts = cleanedFullName.split(' ');
      const firstName = nameParts[0] || cleanedFullName;
      const lastName = nameParts.slice(1).join(' ') || '-';

      await supabase
        .from('members')
        .update({
          first_name: firstName,
          last_name: lastName,
          nickname: nickname,
          grade_class: cleanedGradeClass,
          student_no: studentNo,
          phone_number: phone,
          updated_at: new Date()
        })
        .eq('id', memberId);

      const { data: updatedMember } = await supabase.from('members').select('*').eq('id', memberId).single();

      if (updatedMember.discord_id) {
        try {
          const guildMember = await interaction.guild.members.fetch(updatedMember.discord_id).catch(() => null);
          if (guildMember && typeof guildMember.setNickname === 'function') {
            const newNickname = `[${updatedMember.duty_id || '-'}] ${updatedMember.nickname} (${updatedMember.first_name})`;
            await guildMember.setNickname(newNickname.slice(0, 32)).catch(() => {});
          }
        } catch (e) {}
      }

      await interaction.editReply({
        content: `อัปเดตข้อมูลแล้ว\nชื่อ: [${updatedMember.duty_id || '-'}] ${updatedMember.nickname} (${updatedMember.first_name} ${updatedMember.last_name})\nชั้น: ม.${updatedMember.grade_class} #${updatedMember.student_no}\nเบอร์: ${updatedMember.phone_number}`
      });
    }

    // 8. ระบบมอบหมายและแต่งตั้งตำแหน่ง (Leadership Appointment)
    if (interaction.isButton() && (interaction.customId === 'btn_open_appoint_menu' || /^btn_page_appoint_\d+$/.test(interaction.customId))) {
      const isLeadership = interaction.member.permissions.has(PermissionsBitField.Flags.Administrator) ||
                           (ROLE_IDS.ADMIN && interaction.member.roles.cache.has(ROLE_IDS.ADMIN)) ||
                           interaction.member.roles.cache.has(ROLE_IDS.PRESIDENT) ||
                           interaction.member.roles.cache.has(ROLE_IDS.VICE_PRESIDENT);

      if (!isLeadership) {
        await interaction.reply({
          content: '⛔ สงวนสิทธิ์เฉพาะประธานและผู้บริหารในการแต่งตั้งตำแหน่ง',
          ephemeral: true
        });
        return;
      }

      if (interaction.customId.startsWith('btn_page_appoint_')) await interaction.deferUpdate(); else await interaction.deferReply({ ephemeral: true });

      const { data: activeMembers } = await supabase
        .from('members')
        .select('*')
        .eq('status', 'ACTIVE')
        .order('duty_day')
        .order('duty_id');

      if (!activeMembers || activeMembers.length === 0) {
        await interaction.editReply({
          content: '⚠️ ยังไม่มีสมาชิกที่ได้รับการอนุมัติในระบบ'
        });
        return;
      }

      const { data: leadershipAssignments = [] } = await supabase
        .from('shift_leadership').select('member_id, shift_code, position');

      const appointPageMatch = interaction.customId?.match(/^btn_page_appoint_(\d+)$/);
      const appointPage = appointPageMatch ? parseInt(appointPageMatch[1], 10) : 0;
      const appointRows = buildPaginatedMemberSelectComponents({
        members: activeMembers,
        page: appointPage,
        customId: 'select_appoint_target_member',
        placeholder: '🔍 เลือกสารวัตรที่ต้องการแต่งตั้งตำแหน่ง',
        pageCustomIdPrefix: 'btn_page_appoint',
        formatOption: (m) => {
          const dayText = getDayName(m.duty_day);
          const shiftPositions = leadershipAssignments.filter(a => a.member_id === m.id)
            .map(a => `${a.position === 'HEAD' ? 'หัวหน้า' : 'รอง'}(${canonicalShiftCode(a.shift_code)})`).join(', ');
          const curRole = m.role === 'PRESIDENT' ? '👑 ประธาน' : (shiftPositions || 'สมาชิก');
          return {
            label: `[${m.duty_id || '-'}] ${m.nickname} (${m.first_name} ${m.last_name})`.slice(0, 100),
            description: `${dayText} | ปัจจุบัน: ${curRole}`.slice(0, 100),
            value: m.id
          };
        }
      });
      await interaction.editReply({
        content: '👑 **เลือกสารวัตรที่ต้องการมอบหมายตำแหน่ง:**',
        components: appointRows
      });
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'select_appoint_target_member') {
      const memberId = interaction.values[0];
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

      const roleMenu = new StringSelectMenuBuilder()
        .setCustomId(`select_role_promotion_${member.id}`)
        .setPlaceholder('👑 เลือกตำแหน่งที่ต้องการมอบหมาย')
        .addOptions([
          { label: '⚡ ผู้ดูแลระบบ (System Admin)', description: 'สิทธิ์ดูแลระบบสูงสุดและปรับเปลี่ยนในเว็บ', value: 'APPOINT_ADMIN', emoji: '⚡' },
          { label: '👨‍🏫 ครูที่ปรึกษา (Teacher Advisor)', description: 'ครูที่ปรึกษาฝ่ายสารวัตร สิทธิ์ดูข้อมูล/อนุมัติ', value: 'APPOINT_TEACHER', emoji: '👨‍🏫' },
          { label: '👑 ประธานสารวัตรนักเรียน', description: 'ผู้นำสูงสุดของฝ่ายสารวัตร', value: 'APPOINT_PRESIDENT', emoji: '👑' },
          { label: '🎖️ รองประธานสารวัตรนักเรียน', description: 'รองผู้นำฝ่ายสารวัตร', value: 'APPOINT_VICE_PRESIDENT', emoji: '🎖️' },
          { label: '⭐ หัวหน้าและรองหัวหน้าเวร (เลือกผลัด)', description: 'แต่งตั้งแยกตามผลัด M, T, W, Th, F หรือเวรพิเศษ S', value: 'FLOW_SHIFT_LEADER', emoji: '⭐' },
          { label: '🛡️ สารวัตรนักเรียนทั่วไป', description: 'ปลดยศผู้นำกลับเป็นสมาชิกปกติ', value: 'DEMOTE_MEMBER', emoji: '🛡️' }
        ]);

      const row = new ActionRowBuilder().addComponents(roleMenu);
      await interaction.update({
        content: `👑 **แต่งตั้งตำแหน่งให้:** **[${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})**\nโปรดเลือกตำแหน่งด้านล่าง:`,
        components: [row]
      });
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('btn_promote_')) {
      const memberId = interaction.customId.replace('btn_promote_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

      const isLeadership = interaction.member.permissions.has(PermissionsBitField.Flags.Administrator) ||
                           (ROLE_IDS.ADMIN && interaction.member.roles.cache.has(ROLE_IDS.ADMIN)) ||
                           (ROLE_IDS.TEACHER && interaction.member.roles.cache.has(ROLE_IDS.TEACHER)) ||
                           interaction.member.roles.cache.has(ROLE_IDS.PRESIDENT) ||
                           interaction.member.roles.cache.has(ROLE_IDS.VICE_PRESIDENT);

      if (!isLeadership) {
        await interaction.reply({
          content: '⛔ สงวนสิทธิ์เฉพาะประธานและผู้บริหารในการแต่งตั้งตำแหน่ง',
          ephemeral: true
        });
        return;
      }

      const roleMenu = new StringSelectMenuBuilder()
        .setCustomId(`select_role_promotion_${member.id}`)
        .setPlaceholder('👑 เลือกตำแหน่งที่ต้องการมอบหมาย')
        .addOptions([
          { label: '⚡ ผู้ดูแลระบบ (System Admin)', description: 'สิทธิ์ดูแลระบบสูงสุดและปรับเปลี่ยนในเว็บ', value: 'APPOINT_ADMIN', emoji: '⚡' },
          { label: '👨‍🏫 ครูที่ปรึกษา (Teacher Advisor)', description: 'ครูที่ปรึกษาฝ่ายสารวัตร สิทธิ์ดูข้อมูล/อนุมัติ', value: 'APPOINT_TEACHER', emoji: '👨‍🏫' },
          { label: '👑 ประธานสารวัตรนักเรียน', description: 'ผู้นำสูงสุดของฝ่ายสารวัตร', value: 'APPOINT_PRESIDENT', emoji: '👑' },
          { label: '🎖️ รองประธานสารวัตรนักเรียน', description: 'รองผู้นำฝ่ายสารวัตร', value: 'APPOINT_VICE_PRESIDENT', emoji: '🎖️' },
          { label: '⭐ หัวหน้าและรองหัวหน้าเวร (เลือกผลัด)', description: 'แต่งตั้งแยกตามผลัด M, T, W, Th, F หรือเวรพิเศษ S', value: 'FLOW_SHIFT_LEADER', emoji: '⭐' },
          { label: '🛡️ สารวัตรนักเรียนทั่วไป', description: 'ปลดยศผู้นำกลับเป็นสมาชิกปกติ', value: 'DEMOTE_MEMBER', emoji: '🛡️' }
        ]);

      const row = new ActionRowBuilder().addComponents(roleMenu);
      await interaction.reply({
        content: `👑 **แต่งตั้งตำแหน่งให้:** **[${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})**\nโปรดเลือกตำแหน่งด้านล่าง:`,
        components: [row],
        ephemeral: true
      });
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('select_role_promotion_')) {
      await interaction.deferUpdate();
      const memberId = interaction.customId.replace('select_role_promotion_', '');
      const action = interaction.values[0];

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      if (!member) {
        await interaction.followUp({ content: '❌ ไม่พบข้อมูลสมาชิก', ephemeral: true });
        return;
      }

      // ขั้นที่ 2 ของโฟลว์หัวหน้าและรองหัวหน้า: แสดงเมนูให้เลือกผลัด (M, T, W, Th, F, S)
      if (action === 'FLOW_SHIFT_LEADER') {
        const dayMenu = new StringSelectMenuBuilder()
          .setCustomId(`select_shift_day_appoint_${member.id}`)
          .setPlaceholder('📅 เลือกวันปฏิบัติหน้าที่ที่ต้องการแต่งตั้ง')
          .addOptions([
            { label: '🟡 เวรวันจันทร์ (Monday - M)', value: 'M', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันจันทร์', emoji: '🟡' },
            { label: '🌸 เวรวันอังคาร (Tuesday - T)', value: 'T', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันอังคาร', emoji: '🌸' },
            { label: '🟢 เวรวันพุธ (Wednesday - W)', value: 'W', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันพุธ', emoji: '🟢' },
            { label: '🟠 เวรวันพฤหัสบดี (Th)', value: 'Th', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันพฤหัสบดี', emoji: '🟠' },
            { label: '🔵 เวรวันศุกร์ (Friday - F)', value: 'F', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันศุกร์', emoji: '🔵' },
            { label: '🟣 เวรพิเศษ (Special Duty - S)', value: 'S', description: 'แต่งตั้งหัวหน้า/รอง ประจำเวรพิเศษทุกวัน', emoji: '🟣' }
          ]);

        const rowMenu = new ActionRowBuilder().addComponents(dayMenu);
        const rowBack = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`btn_back_appoint_member_${member.id}`)
            .setLabel('↩️ ย้อนกลับ')
            .setStyle(ButtonStyle.Secondary)
        );

        await interaction.editReply({
          content: `👑 **แต่งตั้งหัวหน้าและรองหัวหน้าเวร:**\n` +
                   `👤 สารวัตร: **[${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})**\n` +
                   `👉 ขั้นที่ 1: เลือกผลัดที่จะแต่งตั้ง (M, T, W, Th, F หรือเวรพิเศษ S):`,
          components: [rowMenu, rowBack]
        });
        return;
      }

      let newRole = member.role;
      let newShiftRole = member.shift_role;
      let roleTitle = '';
      let addRoleId = null;
      let removeRoleIds = [];

      const allHeadAndDeputyRoles = [
        ...Object.values(ROLE_IDS.HEADS || {}),
        ...Object.values(ROLE_IDS.DEPUTIES || {})
      ].filter(Boolean);

      if (action === 'APPOINT_ADMIN') {
        newRole = 'ADMIN';
        roleTitle = '⚡ ผู้ดูแลระบบ (System Admin)';
        addRoleId = ROLE_IDS.ADMIN;
        removeRoleIds = [ROLE_IDS.TEACHER, ROLE_IDS.PRESIDENT, ROLE_IDS.VICE_PRESIDENT, ...allHeadAndDeputyRoles].filter(Boolean);
      } else if (action === 'APPOINT_TEACHER') {
        newRole = 'TEACHER';
        newShiftRole = 'TEACHER';
        roleTitle = '👨‍🏫 ครูที่ปรึกษา (Teacher Advisor)';
        addRoleId = ROLE_IDS.TEACHER;
        removeRoleIds = [ROLE_IDS.ADMIN, ROLE_IDS.PRESIDENT, ROLE_IDS.VICE_PRESIDENT, ...allHeadAndDeputyRoles].filter(Boolean);
      } else if (action === 'APPOINT_PRESIDENT') {
        newRole = 'PRESIDENT';
        roleTitle = '👑 ประธานสารวัตรนักเรียน';
        addRoleId = ROLE_IDS.PRESIDENT;
        removeRoleIds = [ROLE_IDS.ADMIN, ROLE_IDS.TEACHER, ROLE_IDS.VICE_PRESIDENT, ...allHeadAndDeputyRoles].filter(Boolean);
      } else if (action === 'APPOINT_VICE_PRESIDENT') {
        newRole = 'VICE_PRESIDENT';
        roleTitle = '🎖️ รองประธานสารวัตรนักเรียน';
        addRoleId = ROLE_IDS.VICE_PRESIDENT;
        removeRoleIds = [ROLE_IDS.ADMIN, ROLE_IDS.TEACHER, ROLE_IDS.PRESIDENT, ...allHeadAndDeputyRoles].filter(Boolean);
      } else if (action === 'DEMOTE_MEMBER') {
        newRole = 'MEMBER';
        newShiftRole = 'MEMBER';
        roleTitle = '🛡️ สารวัตรนักเรียนทั่วไป';
        removeRoleIds = [
          ROLE_IDS.ADMIN,
          ROLE_IDS.TEACHER,
          ROLE_IDS.PRESIDENT,
          ROLE_IDS.VICE_PRESIDENT,
          ...allHeadAndDeputyRoles
        ].filter(Boolean);
      }

      await supabase
        .from('members')
        .update({
          role: newRole,
          shift_role: newShiftRole,
          updated_at: new Date()
        })
        .eq('id', memberId);

      const { error: clearLeadershipError } = await supabase
        .from('shift_leadership').delete().eq('member_id', memberId);
      if (clearLeadershipError) {
        await interaction.followUp({ content: '❌ อัปเดตตำแหน่งไม่สำเร็จ กรุณาติดตั้ง migration_v10 แล้วลองอีกครั้ง', ephemeral: true });
        return;
      }

      if (member.discord_id) {
        try {
          const guildMember = await interaction.guild.members.fetch(member.discord_id).catch(() => null);
          if (guildMember) {
            if (action === 'APPOINT_TEACHER') {
              const teacherNick = `[ครูที่ปรึกษา] ${member.nickname} (${member.first_name})`.substring(0, 32);
              await guildMember.setNickname(teacherNick).catch(() => {});
            }
            if (addRoleId) await guildMember.roles.add(addRoleId).catch(() => {});
            for (const rid of removeRoleIds.filter(Boolean)) {
              await guildMember.roles.remove(rid).catch(() => {});
            }
          }
        } catch (e) {
          console.warn('Role update error:', e.message);
        }
      }

      await interaction.editReply({
        content: `✅ **แต่งตั้งแล้ว**\n👤 **ชื่อ:** [${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})\n🎖️ **ตำแหน่ง:** ${roleTitle}\n🛡️ **โดย:** <@${interaction.user.id}>`,
        components: []
      });

      const leaderChannel = interaction.guild.channels.cache.find(c => c.name.includes('ห้องประชุมหัวหน้า'));
      if (leaderChannel) {
        const logEmbed = new EmbedBuilder()
          .setTitle('👑 แต่งตั้งตำแหน่ง')
          .setDescription(
            `👤 **ชื่อ:** [${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name}) <@${member.discord_id}>\n` +
            `🎖️ **ตำแหน่ง:** ${roleTitle}\n` +
            `🛡️ **ผู้แต่งตั้ง:** <@${interaction.user.id}>`
          )
          .setColor('#F1C40F')
          .setTimestamp();

        await leaderChannel.send({ embeds: [logEmbed] }).catch(() => {});
      }
      return;
    }

    // ขั้นที่ 3 ของโฟลว์หัวหน้าและรองหัวหน้า: เมื่อเลือกวันแล้ว ให้เลือกว่าจะเป็นหัวหน้า หรือ รองหัวหน้า
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('select_shift_day_appoint_')) {
      await interaction.deferUpdate();
      const memberId = interaction.customId.replace('select_shift_day_appoint_', '');
      const selectedDay = interaction.values[0];

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      if (!member) {
        await interaction.followUp({ content: '❌ ไม่พบข้อมูลสมาชิก', ephemeral: true });
        return;
      }

      const dayName = getDayName(selectedDay);

      const chooseRoleRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_confirm_appoint_${member.id}_${selectedDay}_SHIFT_HEAD`)
          .setLabel(`👑 หัวหน้าเวร (${dayName})`)
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`btn_confirm_appoint_${member.id}_${selectedDay}_SHIFT_DEPUTY`)
          .setLabel(`🎖️ รองหัวหน้าเวร (${dayName})`)
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`btn_back_to_day_${member.id}`)
          .setLabel('↩️ เปลี่ยนวัน')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.editReply({
        content: `👑 **เลือกบทบาทผู้นำประจำ${dayName} (${selectedDay}):**\n` +
                 `👤 สำหรับ: **[${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})**\n` +
                 `👉 ขั้นที่ 2: โปรดเลือกว่าจะเป็น **หัวหน้าเวร** หรือ **รองหัวหน้าเวร**:`,
        components: [chooseRoleRow]
      });
      return;
    }

    // ปุ่มเปลี่ยนวันกลับไปขั้นที่ 1 ของการเลือกวัน
    if (interaction.isButton() && interaction.customId.startsWith('btn_back_to_day_')) {
      await interaction.deferUpdate();
      const memberId = interaction.customId.replace('btn_back_to_day_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

      const dayMenu = new StringSelectMenuBuilder()
        .setCustomId(`select_shift_day_appoint_${member.id}`)
        .setPlaceholder('📅 เลือกวันปฏิบัติหน้าที่ที่ต้องการแต่งตั้ง')
        .addOptions([
          { label: '🟡 เวรวันจันทร์ (Monday - M)', value: 'M', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันจันทร์', emoji: '🟡' },
          { label: '🌸 เวรวันอังคาร (Tuesday - T)', value: 'T', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันอังคาร', emoji: '🌸' },
          { label: '🟢 เวรวันพุธ (Wednesday - W)', value: 'W', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันพุธ', emoji: '🟢' },
          { label: '🟠 เวรวันพฤหัสบดี (Th)', value: 'Th', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันพฤหัสบดี', emoji: '🟠' },
          { label: '🔵 เวรวันศุกร์ (Friday - F)', value: 'F', description: 'แต่งตั้งหัวหน้า/รอง ประจำวันศุกร์', emoji: '🔵' },
          { label: '🟣 เวรพิเศษ (Special Duty - S)', value: 'S', description: 'แต่งตั้งหัวหน้า/รอง ประจำเวรพิเศษทุกวัน', emoji: '🟣' }
        ]);

      const rowMenu = new ActionRowBuilder().addComponents(dayMenu);
      const rowBack = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_back_appoint_member_${member.id}`)
          .setLabel('↩️ ย้อนกลับ')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.editReply({
        content: `👑 **แต่งตั้งหัวหน้าและรองหัวหน้าเวร:**\n` +
                 `👤 สารวัตร: **[${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})**\n` +
                 `👉 ขั้นที่ 1: เลือกผลัดที่จะแต่งตั้ง (M, T, W, Th หรือเวรพิเศษ S):`,
        components: [rowMenu, rowBack]
      });
      return;
    }

    // ปุ่มย้อนกลับไปเมนูเลือกตำแหน่งหลัก
    if (interaction.isButton() && interaction.customId.startsWith('btn_back_appoint_member_')) {
      await interaction.deferUpdate();
      const memberId = interaction.customId.replace('btn_back_appoint_member_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

      const roleMenu = new StringSelectMenuBuilder()
        .setCustomId(`select_role_promotion_${member.id}`)
        .setPlaceholder('👑 เลือกตำแหน่งที่ต้องการมอบหมาย')
        .addOptions([
          { label: '⚡ ผู้ดูแลระบบ (System Admin)', description: 'สิทธิ์ดูแลระบบสูงสุดและปรับเปลี่ยนในเว็บ', value: 'APPOINT_ADMIN', emoji: '⚡' },
          { label: '👨‍🏫 ครูที่ปรึกษา (Teacher Advisor)', description: 'ครูที่ปรึกษาฝ่ายสารวัตร สิทธิ์ดูข้อมูล/อนุมัติ', value: 'APPOINT_TEACHER', emoji: '👨‍🏫' },
          { label: '👑 ประธานสารวัตรนักเรียน', description: 'ผู้นำสูงสุดของฝ่ายสารวัตร', value: 'APPOINT_PRESIDENT', emoji: '👑' },
          { label: '🎖️ รองประธานสารวัตรนักเรียน', description: 'รองผู้นำฝ่ายสารวัตร', value: 'APPOINT_VICE_PRESIDENT', emoji: '🎖️' },
          { label: '⭐ หัวหน้าและรองหัวหน้าเวร (เลือกผลัด)', description: 'แต่งตั้งแยกตามผลัด M, T, W, Th, F หรือเวรพิเศษ S', value: 'FLOW_SHIFT_LEADER', emoji: '⭐' },
          { label: '🛡️ สารวัตรนักเรียนทั่วไป', description: 'ปลดยศผู้นำกลับเป็นสมาชิกปกติ', value: 'DEMOTE_MEMBER', emoji: '🛡️' }
        ]);

      const row = new ActionRowBuilder().addComponents(roleMenu);
      await interaction.editReply({
        content: `👑 **แต่งตั้งตำแหน่งให้:** **[${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})**\nโปรดเลือกตำแหน่งด้านล่าง:`,
        components: [row]
      });
      return;
    }

    // ขั้นที่ 4: ยืนยันการแต่งตั้งหัวหน้าเวร หรือ รองหัวหน้าเวร
    if (interaction.isButton() && interaction.customId.startsWith('btn_confirm_appoint_')) {
      await interaction.deferUpdate();
      const raw = interaction.customId.replace('btn_confirm_appoint_', '');
      const parts = raw.split('_');
      const roleType = parts.slice(-2).join('_'); // 'SHIFT_HEAD' or 'SHIFT_DEPUTY'
      const selectedDay = parts[parts.length - 3];
      const memberId = parts.slice(0, parts.length - 3).join('_');

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      if (!member) {
        await interaction.followUp({ content: '❌ ไม่พบข้อมูลสมาชิกในระบบ', ephemeral: true });
        return;
      }

      const isHead = roleType === 'SHIFT_HEAD';
      const dayName = getDayName(selectedDay);
      const roleTitle = isHead ? `👑 หัวหน้าเวร (${dayName})` : `🎖️ รองหัวหน้าเวร (${dayName})`;
      const addRoleId = isHead ? ROLE_IDS.HEADS[selectedDay] : ROLE_IDS.DEPUTIES[selectedDay];

      if (!addRoleId || !memberBelongsToLeadershipShift(member.duty_day, selectedDay)) {
        await interaction.followUp({ content: '❌ แต่งตั้งไม่สำเร็จ: สมาชิกต้องอยู่ในผลัดที่เลือก และต้องตั้งค่า Discord role ของผลัดนั้นให้ครบ', ephemeral: true });
        return;
      }

      const position = isHead ? 'HEAD' : 'DEPUTY';
      const { data: previousAssignment, error: previousError } = await supabase
        .from('shift_leadership')
        .select('member_id')
        .in('shift_code', expandShiftCodeAliases([selectedDay]))
        .eq('position', position)
        .maybeSingle();
      if (previousError) {
        await interaction.followUp({ content: '❌ อ่านตำแหน่งเดิมไม่สำเร็จ โปรดติดตั้ง migration_v10 แล้วลองอีกครั้ง', ephemeral: true });
        return;
      }

      const { data: sameShiftAssignment, error: sameShiftError } = await supabase
        .from('shift_leadership')
        .select('position')
        .eq('member_id', memberId)
        .in('shift_code', expandShiftCodeAliases([selectedDay]))
        .maybeSingle();
      if (sameShiftError || (sameShiftAssignment && sameShiftAssignment.position !== position)) {
        await interaction.followUp({ content: '❌ สารวัตรคนเดียวกันเป็นทั้งหัวหน้าและรองหัวหน้าในผลัดเดียวกันไม่ได้', ephemeral: true });
        return;
      }

      const { error: assignError } = await supabase
        .from('shift_leadership')
        .upsert({
          shift_code: selectedDay,
          position,
          member_id: memberId,
          assigned_by: interaction.user.id,
          updated_at: new Date().toISOString()
        }, { onConflict: 'shift_code,position' });
      if (assignError) {
        await interaction.followUp({ content: '❌ บันทึกตำแหน่งไม่สำเร็จ โปรดติดตั้ง migration_v10 แล้วลองอีกครั้ง', ephemeral: true });
        return;
      }

      if (previousAssignment?.member_id && previousAssignment.member_id !== memberId) {
        const previousRoleId = isHead ? ROLE_IDS.HEADS[selectedDay] : ROLE_IDS.DEPUTIES[selectedDay];
        if (previousRoleId) {
          const previousMember = await supabase.from('members').select('discord_id').eq('id', previousAssignment.member_id).maybeSingle();
          if (previousMember.data?.discord_id) {
            const oldGuildMember = await interaction.guild.members.fetch(previousMember.data.discord_id).catch(() => null);
            if (oldGuildMember?.roles.cache.has(previousRoleId)) await oldGuildMember.roles.remove(previousRoleId).catch(() => {});
          }
        }
      }

      if (member.discord_id) {
        try {
          const guildMember = await interaction.guild.members.fetch(member.discord_id).catch(() => null);
          if (guildMember) {
            await guildMember.roles.add(addRoleId).catch(() => {});
          }
        } catch (e) {
          console.warn('Role update error:', e.message);
        }
      }

      await interaction.editReply({
        content: `✅ **แต่งตั้งตำแหน่งเรียบร้อยแล้ว**\n` +
                 `👤 **ชื่อ:** [${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})\n` +
                 `🎖️ **ตำแหน่ง:** ${roleTitle}\n` +
                 `📅 **ผลัดที่รับตำแหน่ง:** ${getDayName(selectedDay)} (${selectedDay})\n` +
                 `🛡️ **ผู้แต่งตั้ง:** <@${interaction.user.id}>`,
        components: []
      });

      const leaderChannel = interaction.guild.channels.cache.find(c => c.name.includes('ห้องประชุมหัวหน้า'));
      if (leaderChannel) {
        const logEmbed = new EmbedBuilder()
          .setTitle('👑 แต่งตั้งตำแหน่งผู้นำเวร')
          .setDescription(
            `👤 **ชื่อ:** [${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name}) <@${member.discord_id}>\n` +
            `🎖️ **ตำแหน่ง:** ${roleTitle}\n` +
            `📅 **ผลัดที่รับตำแหน่ง:** ${getDayName(selectedDay)} (${selectedDay})\n` +
            `🛡️ **ผู้แต่งตั้ง:** <@${interaction.user.id}>`
          )
          .setColor(isHead ? '#F1C40F' : '#3498DB')
          .setTimestamp();

        await leaderChannel.send({ embeds: [logEmbed] }).catch(() => {});
      }
      return;
    }

    // 9. ระบบปลดหน้าที่ / ถอดยศ / ปลดพ้นสภาพสารวัตร (Demote & Dismiss System)
    if (interaction.isButton() && (interaction.customId === 'btn_open_demote_menu' || interaction.customId === 'btn_open_remove_member_menu')) {
      const isLeadership = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                           (ROLE_IDS.ADMIN && interaction.member?.roles.cache.has(ROLE_IDS.ADMIN)) ||
                           interaction.member?.roles.cache.has(ROLE_IDS.PRESIDENT) ||
                           interaction.member?.roles.cache.has(ROLE_IDS.VICE_PRESIDENT) ||
                           interaction.guild?.ownerId === interaction.user.id;

      if (!isLeadership) {
        await interaction.reply({
          content: '⛔ สงวนสิทธิ์เฉพาะผู้บริหาร, ประธาน และรองประธานสารวัตรเท่านั้นในการสั่งการปลดหน้าที่',
          ephemeral: true
        });
        return;
      }

      await handleOpenDemoteMenu(interaction, null, 0);
      return;
    }

    if (interaction.isButton() && /^btn_page_demote_\d+$/.test(interaction.customId)) {
      await interaction.deferUpdate();
      const demotePage = parseInt(interaction.customId.replace('btn_page_demote_', ''), 10) || 0;
      await handleOpenDemoteMenu(interaction, null, demotePage);
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'select_demote_target_member') {
      const memberId = interaction.values[0];
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      if (!member) {
        await interaction.update({ content: '❌ ไม่พบข้อมูลสมาชิก', embeds: [], components: [] });
        return;
      }
      return await renderDemoteLevelSelection(interaction, member);
    }

    // เลือกระดับ 1: ปลดตำแหน่งผู้นำ
    if (interaction.isButton() && interaction.customId.startsWith('btn_demote_level_1_')) {
      const memberId = interaction.customId.replace('btn_demote_level_1_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      if (!member) {
        await interaction.update({ content: '❌ ไม่พบข้อมูลสมาชิก', embeds: [], components: [] });
        return;
      }

      const { data: leadershipAssignments = [] } = await supabase
        .from('shift_leadership').select('shift_code, position').eq('member_id', member.id);
      const shiftPositions = leadershipAssignments.map(a => `${a.position === 'HEAD' ? 'หัวหน้าเวร' : 'รองหัวหน้าเวร'} (${canonicalShiftCode(a.shift_code)})`);

      const curRoleText = member.role === 'ADMIN' ? '⚡ ผู้ดูแลระบบ (System Admin)' :
                          member.role === 'PRESIDENT' ? '👑 ประธานสารวัตร' :
                          member.role === 'VICE_PRESIDENT' ? '🎖️ รองประธานสารวัตร' :
                          shiftPositions.length ? shiftPositions.join(' • ') : 'ผู้นำ';

      const confirmEmbed = new EmbedBuilder()
        .setTitle('⚠️ ยืนยันการปลดตำแหน่งผู้นำ (ระดับ 1)')
        .setDescription(
          `คุณกำลังจะปลดตำแหน่งผู้นำของ **[${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})**:\n\n` +
          `• 🎖️ **ตำแหน่งเดิม:** ${curRoleText}\n` +
          `• 🔻 **ผลการปลด:** ปรับยศกลับเป็น **"สารวัตรนักเรียนทั่วไป (MEMBER)"**\n` +
          `• 🛡️ **ยศ Discord:** ถอดยศประธาน / รองประธาน / หัวหน้าเวร / รองหัวหน้าเวร ออก\n` +
          `• ✅ **สิ่งที่คงเดิม:** ยังคงเป็นสารวัตรนักเรียน, คงรหัสเวร \`[${member.duty_id || '-'}]\`, และเข้าเวรผลัดเดิมตามปกติ\n` +
          `• 📋 **การบันทึก:** บันทึกประวัติลงห้อง #log อัตโนมัติ (ไม่มีการส่ง DM แจ้งเตือน)\n\n` +
          `**หากต้องการดำเนินการต่อ โปรดยืนยันด้านล่าง**`
        )
        .setColor('#E67E22')
        .setFooter({ text: 'SARAWAT Demote System • ระดับ 1 ปลดตำแหน่งผู้นำ' });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_confirm_demote_LEADER_${member.id}`)
          .setLabel('⚠️ ยืนยันปลดตำแหน่งผู้นำ')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId('btn_cancel_demote')
          .setLabel('❌ ยกเลิก')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.update({
        embeds: [confirmEmbed],
        components: [row]
      });
      return;
    }

    // เลือกระดับ 2: ปลดพ้นสภาพสารวัตร (ถอดถอน/คืนรหัส)
    if (interaction.isButton() && interaction.customId.startsWith('btn_demote_level_2_')) {
      const memberId = interaction.customId.replace('btn_demote_level_2_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      if (!member) {
        await interaction.update({ content: '❌ ไม่พบข้อมูลสมาชิก', embeds: [], components: [] });
        return;
      }

      const confirmEmbed = new EmbedBuilder()
        .setTitle('🚨 ยืนยันการปลดพ้นสภาพสารวัตร (ระดับ 2 - DESTRUCTIVE)')
        .setDescription(
          `⚠️ **คำเตือนความปลอดภัย (ปลดถาวร/คืนรหัสเวร)**\n\n` +
          `คุณกำลังจะปลดพ้นสภาพสารวัตรของ **[${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})**:\n\n` +
          `• 🚫 **ผลการปลด:** พ้นสภาพจากการเป็นสารวัตรนักเรียน (\`status: INACTIVE\`)\n` +
          `• 🔄 **รหัสเวร:** ปลดและคืนรหัสเวร \`[${member.duty_id || '-'}]\` กลับสู่ระบบเป็นสล็อตว่าง\n` +
          `• 🛡️ **ยศ Discord:** ถอดยศสารวัตรทั้งหมด (ยศยืนยัน, ยศผลัดเวร, ยศผู้นำ) และรีเซ็ตชื่อเล่น\n` +
          `• 📋 **การบันทึก:** บันทึกประวัติลงห้อง #log อัตโนมัติ (ไม่มีการส่ง DM แจ้งเตือน)\n\n` +
          `**หากแน่ใจ ให้กดปุ่มยืนยันด้านล่างเพื่อดำเนินการทันที**`
        )
        .setColor('#C0392B')
        .setFooter({ text: 'SARAWAT Demote System • ระดับ 2 ปลดพ้นสภาพ' });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_confirm_demote_DISMISS_${member.id}`)
          .setLabel('🚨 ยืนยันปลดพ้นสภาพสารวัตร')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId('btn_cancel_demote')
          .setLabel('❌ ยกเลิก')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.update({
        embeds: [confirmEmbed],
        components: [row]
      });
      return;
    }

    // ยืนยันปลดระดับ 1: ผู้นำ -> สมาชิกทั่วไป
    if (interaction.isButton() && interaction.customId.startsWith('btn_confirm_demote_LEADER_')) {
      await interaction.deferUpdate();
      const memberId = interaction.customId.replace('btn_confirm_demote_LEADER_', '');

      try {
        const { member } = await executeDemoteLeader(memberId, interaction.user.id, interaction.guild);

        const successEmbed = new EmbedBuilder()
          .setTitle('✅ ปลดตำแหน่งผู้นำสำเร็จ')
          .setDescription(
            `ดำเนินการปลดตำแหน่งผู้นำเรียบร้อยแล้ว:\n\n` +
            `• 👤 **สารวัตร:** [${member.duty_id || '-'}] ${member.nickname} (${member.first_name} ${member.last_name})\n` +
            `• 🛡️ **ตำแหน่งใหม่:** สารวัตรนักเรียนทั่วไป (MEMBER)\n` +
            `• 📅 **ผลัดเวร:** ${getDayName(member.duty_day)} (ยังคงปฏิบัติหน้าที่ตามปกติ)\n` +
            `• 👮 **ผู้ดำเนินการ:** <@${interaction.user.id}>\n\n` +
            `*(บันทึกข้อมูลลงระบบและแจ้งเตือนในห้อง #log เรียบร้อยแล้ว)*`
          )
          .setColor('#2ECC71')
          .setTimestamp();

        await interaction.editReply({
          embeds: [successEmbed],
          components: []
        });
      } catch (err) {
        await interaction.editReply({
          content: `❌ เกิดข้อผิดพลาดในการปลดตำแหน่ง: ${err.message}`,
          embeds: [],
          components: []
        });
      }
      return;
    }

    // ยืนยันปลดระดับ 2: พ้นสภาพสารวัตร คืนรหัสเวร
    if (interaction.isButton() && (interaction.customId.startsWith('btn_confirm_demote_DISMISS_') || interaction.customId.startsWith('btn_confirm_remove_'))) {
      await interaction.deferUpdate();
      const memberId = interaction.customId.startsWith('btn_confirm_demote_DISMISS_')
        ? interaction.customId.replace('btn_confirm_demote_DISMISS_', '')
        : interaction.customId.replace('btn_confirm_remove_', '');

      try {
        const { member, freedDutyId } = await executeDismissMember(memberId, interaction.user.id, interaction.guild);

        const successEmbed = new EmbedBuilder()
          .setTitle('✅ ปลดพ้นสภาพสารวัตรสำเร็จ')
          .setDescription(
            `ดำเนินการปลดพ้นสภาพสารวัตรนักเรียนเรียบร้อยแล้ว:\n\n` +
            `• 👤 **ชื่อ-สกุล:** ${member.first_name} ${member.last_name} (${member.nickname})\n` +
            `• 🚫 **สถานะ:** พ้นสภาพสารวัตร (\`INACTIVE\`)\n` +
            `• 🔄 **คืนรหัสเวร:** \`[${freedDutyId || '-'}]\` สู่ระบบ (พร้อมจัดสรรใหม่)\n` +
            `• 🛡️ **ยศ Discord:** ถอดยศสารวัตรและรีเซ็ตชื่อเล่นแล้ว\n` +
            `• 👮 **ผู้ดำเนินการ:** <@${interaction.user.id}>\n\n` +
            `*(บันทึกข้อมูลลงระบบและแจ้งเตือนในห้อง #log เรียบร้อยแล้ว)*`
          )
          .setColor('#2ECC71')
          .setTimestamp();

        await interaction.editReply({
          embeds: [successEmbed],
          components: []
        });
      } catch (err) {
        await interaction.editReply({
          content: `❌ เกิดข้อผิดพลาดในการปลดพ้นสภาพ: ${err.message}`,
          embeds: [],
          components: []
        });
      }
      return;
    }

    // ยกเลิกการปลดหน้าที่
    if (interaction.isButton() && (interaction.customId === 'btn_cancel_demote' || interaction.customId === 'btn_cancel_remove')) {
      await interaction.update({
        content: '❌ **ยกเลิกการปลดหน้าที่เรียบร้อยแล้ว** ไม่มีการเปลี่ยนแปลงข้อมูลหรือยศใดๆ',
        embeds: [],
        components: []
      });
      return;
    }

    // 10. จัดการคดีแจ้งเหตุ (มอบหมายเวร / ปิดคดี)
    if (interaction.isButton() && interaction.customId.startsWith('btn_assign_case_')) {
      const caseId = interaction.customId.replace('btn_assign_case_', '');
      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId(`select_assign_case_${caseId}`)
        .setPlaceholder('เลือกเวรที่ต้องการมอบหมาย')
        .addOptions([
          { label: 'วันจันทร์ (M)', value: 'M', emoji: '🔵' },
          { label: 'วันอังคาร (T)', value: 'T', emoji: '🟣' },
          { label: 'วันพุธ (W)', value: 'W', emoji: '🟢' },
          { label: 'วันพฤหัสบดี (Th)', value: 'Th', emoji: '🟠' },
          { label: 'วันศุกร์ (F)', value: 'F', emoji: '🔴' },
          { label: 'เวรพิเศษทุกวัน (S)', value: 'S', emoji: '⭐' }
        ]);

      const row = new ActionRowBuilder().addComponents(selectMenu);
      await interaction.reply({
        content: `มอบหมายคดี **${caseId}** ให้เวรรับผิดชอบ:`,
        components: [row],
        ephemeral: true
      });
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('select_assign_case_')) {
      await interaction.deferUpdate();
      const caseId = interaction.customId.replace('select_assign_case_', '');
      const selectedDay = interaction.values[0];
      const dayText = getDayName(selectedDay);

      await supabase.from('cases').update({
        assigned_duty_day: selectedDay,
        status: 'INVESTIGATING'
      }).eq('case_id', caseId);

      await interaction.editReply({
        content: `มอบหมายคดี ${caseId} ให้ **${dayText}** แล้ว`,
        components: []
      });

      if (interaction.message && interaction.message.embeds.length > 0) {
        const oldEmbed = interaction.message.embeds[0];
        const newEmbed = EmbedBuilder.from(oldEmbed).setColor('#F39C12');
        let desc = newEmbed.data.description || '';
        desc = desc.replace(/สถานะ: .*/g, `สถานะ: 🔍 กำลังตรวจสอบ (${dayText})`);
        newEmbed.setDescription(desc);
        await interaction.message.edit({ embeds: [newEmbed] }).catch(() => {});
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('btn_close_case_')) {
      const caseId = interaction.customId.replace('btn_close_case_', '');

      const modal = new ModalBuilder()
        .setCustomId(`modal_close_case_${caseId}`)
        .setTitle(`ปิดคดี ${caseId}`)
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('resolution_notes')
              .setLabel('บันทึกผลการตรวจสอบ / การดำเนินการ')
              .setStyle(TextInputStyle.Paragraph)
              .setPlaceholder('ระบุผลการลงพื้นที่ หรือบทลงโทษ...')
              .setRequired(true)
          )
        );

      await interaction.showModal(modal);
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_close_case_')) {
      const caseId = interaction.customId.replace('modal_close_case_', '');
      const notes = interaction.fields.getTextInputValue('resolution_notes');

      await supabase.from('cases').update({
        status: 'RESOLVED',
        resolution_notes: notes
      }).eq('case_id', caseId);

      await interaction.reply({
        content: `ปิดคดี **${caseId}** แล้ว\nบันทึก: ${notes}`,
        ephemeral: true
      });

      if (interaction.message && interaction.message.embeds.length > 0) {
        const oldEmbed = interaction.message.embeds[0];
        const newEmbed = EmbedBuilder.from(oldEmbed).setColor('#2ECC71');
        let desc = newEmbed.data.description || '';
        desc = desc.replace(/สถานะ: .*/g, `สถานะ: ✅ ปิดคดีแล้ว\nบันทึก: ${notes}`);
        newEmbed.setDescription(desc);
        await interaction.message.edit({ embeds: [newEmbed], components: [] }).catch(() => {});
      }
      return;
    }

  return UNHANDLED;
}

module.exports = { handleLeadershipAndCasesInteractions };
