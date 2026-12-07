const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

async function handleProfileEditAndDutyInteractions(interaction, ctx) {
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

    if (interaction.isButton() && interaction.customId === 'btn_service_edit_profile') {
      await interaction.deferReply({ ephemeral: true });
      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!member) {
        await interaction.editReply({
          content: '⚠️ **ไม่พบข้อมูลสารวัตรในระบบ:** บัญชี Discord ของคุณยังไม่ได้ลงทะเบียนสารวัตร กรุณาไปที่ห้องลงทะเบียนก่อนครับ'
        });
        return;
      }

      const shiftLabel = getShiftLabel(member.duty_day);
      const isSpecial = member.duty_day && member.duty_day.endsWith('S');
      const weekday = member.duty_day ? baseDutyDay(member.duty_day) : 'M';
      const weekdayName = DAY_NAMES[weekday] || weekday;

      const profileEmbed = new EmbedBuilder()
        .setTitle('✏️ ศูนย์แก้ไขข้อมูลสารวัตรนักเรียน')
        .setDescription(
          `สวัสดีครับคุณ **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
          `กรุณาเลือกช่องทางดำเนินการแก้ไขข้อมูลของคุณด้านล่างนี้:\n\n` +
          `• 🌐 **เปิดหน้าโปรไฟล์และแก้ไขบนเว็บ (แนะนำ):** ดูบัตร 3D ครอปรูปถ่าย และแก้ไขข้อมูลส่วนตัวครบจบในที่เดียว\n` +
          `• 📸 **เปลี่ยนรูปถ่ายหน้าตรง:** ตัดรูปขนาด 1 นิ้ว (3:4) บนเว็บ อัปเดตบัตรทันที\n` +
          `• 📝 **แก้ไขข้อมูลตัวอักษรใน Discord:** กรอกฟอร์ม Modal เพื่อส่งคำขอแก้ไข`
        )
        .addFields(
          { name: '👤 ชื่อ-นามสกุล', value: `\`${member.first_name} ${member.last_name}\``, inline: true },
          { name: '🏷️ ชื่อเล่น', value: `\`${member.nickname || '-'}\``, inline: true },
          { name: '🏫 ชั้น / เลขที่', value: `ม.\`${member.grade_class || '-'}\` เลขที่ \`#${member.student_no || '-'}\``, inline: true },
          { name: '📞 เบอร์โทรศัพท์', value: `\`${member.phone_number || '-'}\``, inline: true },
          { name: '📅 วันปฏิบัติหน้าที่', value: `วัน${weekdayName} (\`${weekday}\`)`, inline: true },
          { name: '🏷️ ผลัดเวรสุทธิ', value: `**${shiftLabel}** ${isSpecial ? '⭐' : ''}`, inline: true }
        )
        .setColor('#3498DB')
        .setFooter({ text: 'ศูนย์บริการสารวัตร • โรงเรียนพระนารายณ์ (ข้อความนี้เห็นเฉพาะคุณ)' });

      if (member.profile_image_url) {
        profileEmbed.setThumbnail(member.profile_image_url);
      }

      // สร้าง Secure Token สำหรับเปิดหน้าโปรไฟล์บนเว็บโดยตรง
      const authPayload = {
        id: interaction.user.id,
        username: interaction.user.username,
        memberId: member.id,
        dutyId: member.duty_id,
        role: member.role || 'MEMBER',
        exp: Math.floor(Date.now() / 1000) + 3600 // หมดอายุใน 1 ชั่วโมง (วินาที)
      };
      const authToken = signAuthToken(authPayload);
      const webProfileUrl = `${getWebDashboardUrl()}/?auth=${authToken}&edit=self`;

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('🌐 เปิดโปรไฟล์ & แก้ไขบนเว็บ')
          .setStyle(ButtonStyle.Link)
          .setURL(webProfileUrl),
        new ButtonBuilder()
          .setCustomId(`btn_edit_choice_photo_${member.id}`)
          .setLabel('📸 ครอปรูป 1 นิ้ว')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`btn_edit_choice_text_${member.id}`)
          .setLabel('📝 แก้ไขใน Discord')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.editReply({
        embeds: [profileEmbed],
        components: [row]
      });
      return;
    }

    // 📸 เส้นทางที่ 1: เปลี่ยนเฉพาะรูปถ่ายหน้าตรง (อัปเดตบัตรทันที)
    if (interaction.isButton() && interaction.customId.startsWith('btn_edit_choice_photo_')) {
      const memberId = interaction.customId.replace('btn_edit_choice_photo_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!member || member.discord_id !== interaction.user.id) {
        await interaction.reply({ content: '⛔ เมนูนี้เฉพาะเจ้าของข้อมูลเท่านั้นครับ', ephemeral: true });
        return;
      }

      // เปิด Session รับรูปถ่ายในห้องศูนย์บริการสารวัตรเป็นเวลา 5 นาที
      activeServicePhotoSessions.set(interaction.user.id, {
        member,
        timestamp: Date.now()
      });

      // สร้าง token สำหรับเปิดหน้าเว็บครอปรูป 1 นิ้ว (3:4)
      const cropToken = crypto.randomBytes(32).toString('hex');
      try {
        await supabase.from('crop_tokens').insert({
          token: cropToken,
          member_id: member.id,
          discord_id: interaction.user.id,
          source_image_url: member.profile_image_url || 'https://placehold.co/600x800/png?text=Profile',
          expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString()
        });
      } catch (e) {}

      const cropUrl = `${getWebDashboardUrl()}/crop?token=${cropToken}`;

      const photoEmbed = new EmbedBuilder()
        .setTitle('📸 ปรับเปลี่ยนรูปถ่ายหน้าตรง 1 นิ้ว (เปิดรับรูปในช่องนี้แล้ว)')
        .setDescription(
          `สวัสดีครับคุณ **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
          `บอทได้เปิดรับรูปถ่ายของคุณในห้องนี้เรียบร้อยแล้ว (Session มีอายุ 5 นาที)\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `👉 **ขั้นตอนดำเนินการ:**\n` +
          `1. **แนบส่งรูปถ่ายหน้าตรงใหม่** ของคุณเข้ามาในช่องนี้ได้ทันที\n` +
          `2. เมื่อส่งแล้ว บอทจะส่งการ์ดพร้อมปุ่ม **[🔲 ปรับแต่ง/ครอบรูป (ขนาด 1 นิ้ว)]** ให้จัดสัดส่วนใบหน้า 3:4 บนเว็บ\n` +
          `3. เมื่อตัดแต่งและกดยืนยันบนเว็บ บัตรประจำตัว 3D ของคุณจะอัปเดตทันที!\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `💡 *หรือกดปุ่ม "🔲 เปิดเว็บครอปรูปขนาด 1 นิ้ว" ด้านล่างเพื่อจัดตำแหน่งรูปเดิมได้ทันที*`
        )
        .setColor('#2ECC71')
        .setFooter({ text: 'ศูนย์บริการสารวัตร • โรงเรียนพระนารายณ์ (ข้อความนี้เห็นเฉพาะคุณ)' });

      if (member.profile_image_url) {
        photoEmbed.setThumbnail(member.profile_image_url);
      }

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('🔲 เปิดเว็บครอปรูปขนาด 1 นิ้ว')
          .setStyle(ButtonStyle.Link)
          .setURL(cropUrl),
        new ButtonBuilder()
          .setLabel('🪪 เปิดดูบัตรประจำตัว 3D')
          .setStyle(ButtonStyle.Link)
          .setURL(`${getBaseUrl()}/card?id=${member.id}`)
      );

      await interaction.reply({
        embeds: [photoEmbed],
        components: [row],
        ephemeral: true
      });
      return;
    }

    // 📝 เส้นทางที่ 2: เปิด Modal ฟอร์มแก้ไขข้อมูลตัวอักษร
    if (interaction.isButton() && interaction.customId.startsWith('btn_edit_choice_text_')) {
      const memberId = interaction.customId.replace('btn_edit_choice_text_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!member || member.discord_id !== interaction.user.id) {
        await interaction.reply({ content: '⛔ เมนูนี้เฉพาะเจ้าของข้อมูลเท่านั้นครับ', ephemeral: true });
        return;
      }

      const modal = new ModalBuilder()
        .setCustomId(`modal_edit_profile_${member.id}`)
        .setTitle('📝 แบบฟอร์มขอแก้ไขข้อมูลส่วนตัว');

      const inputFullName = new TextInputBuilder()
        .setCustomId('input_edit_full_name')
        .setLabel('ชื่อ-นามสกุลจริง (ระบุคำนำหน้าด้วย)')
        .setStyle(TextInputStyle.Short)
        .setValue(`${member.first_name || ''} ${member.last_name || ''}`.trim())
        .setRequired(true)
        .setMaxLength(60);

      const inputNickname = new TextInputBuilder()
        .setCustomId('input_edit_nickname')
        .setLabel('ชื่อเล่น')
        .setStyle(TextInputStyle.Short)
        .setValue(member.nickname || '')
        .setRequired(true)
        .setMaxLength(30);

      const inputGradeClass = new TextInputBuilder()
        .setCustomId('input_edit_grade_class')
        .setLabel('ชั้นเรียน / ห้อง (เช่น 5/6)')
        .setStyle(TextInputStyle.Short)
        .setValue(member.grade_class || '')
        .setRequired(true)
        .setMaxLength(15);

      const inputStudentNo = new TextInputBuilder()
        .setCustomId('input_edit_student_no')
        .setLabel('เลขที่ (ตัวเลขเท่านั้น เช่น 23)')
        .setStyle(TextInputStyle.Short)
        .setValue(String(member.student_no || ''))
        .setRequired(true)
        .setMaxLength(5);

      const inputPhone = new TextInputBuilder()
        .setCustomId('input_edit_phone')
        .setLabel('เบอร์โทรศัพท์ติดต่อ')
        .setStyle(TextInputStyle.Short)
        .setValue(member.phone_number || '')
        .setRequired(false)
        .setMaxLength(20);

      modal.addComponents(
        new ActionRowBuilder().addComponents(inputFullName),
        new ActionRowBuilder().addComponents(inputNickname),
        new ActionRowBuilder().addComponents(inputGradeClass),
        new ActionRowBuilder().addComponents(inputStudentNo),
        new ActionRowBuilder().addComponents(inputPhone)
      );

      await interaction.showModal(modal);
      return;
    }

    // 📝 จัดการการส่งฟอร์มขอแก้ไขข้อมูลส่วนตัวสารวัตร
    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_edit_profile_')) {
      const memberId = interaction.customId.replace('modal_edit_profile_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!member || member.discord_id !== interaction.user.id) {
        await interaction.reply({ content: '⛔ คุณไม่มีสิทธิ์ส่งคำขอนี้', ephemeral: true });
        return;
      }

      await interaction.deferReply({ ephemeral: true });

      const rawFullName = interaction.fields.getTextInputValue('input_edit_full_name')?.trim();
      const rawNickname = interaction.fields.getTextInputValue('input_edit_nickname')?.trim();
      const rawGradeClass = interaction.fields.getTextInputValue('input_edit_grade_class')?.trim();
      const rawStudentNo = interaction.fields.getTextInputValue('input_edit_student_no')?.trim();
      const rawPhone = interaction.fields.getTextInputValue('input_edit_phone')?.trim();

      const cleaned = cleanFullName(rawFullName);
      const parts = cleaned.split(' ');
      const firstName = parts[0] || member.first_name;
      const lastName = parts.slice(1).join(' ') || member.last_name;
      const gradeClass = cleanGradeClass(rawGradeClass);
      const studentNo = parseInt(rawStudentNo.replace(/[^0-9]/g, ''), 10) || member.student_no;
      const nickname = rawNickname || member.nickname;
      const phone = rawPhone || member.phone_number || '-';

      const oldData = {
        first_name: member.first_name,
        last_name: member.last_name,
        nickname: member.nickname,
        grade_class: member.grade_class,
        student_no: member.student_no,
        phone_number: member.phone_number
      };

      const newData = {
        first_name: firstName || member.first_name,
        last_name: lastName || member.last_name,
        nickname: nickname,
        grade_class: gradeClass,
        student_no: studentNo,
        phone_number: phone
      };

      // บันทึกคำขอลงตาราง profile_edit_requests (ถ้ามีตาราง)
      let requestId = crypto.randomBytes(8).toString('hex');
      try {
        const { data: reqRecord } = await supabase
          .from('profile_edit_requests')
          .insert({
            member_id: member.id,
            discord_id: interaction.user.id,
            old_data: oldData,
            new_data: newData,
            status: 'PENDING'
          })
          .select()
          .single();
        if (reqRecord?.id) requestId = reqRecord.id;
      } catch (dbErr) {
        console.warn('[EDIT REQUEST DB NOTICE]:', dbErr.message);
      }

      // แจ้งเตือนสารวัตรผู้ส่ง
      const confirmEmbed = new EmbedBuilder()
        .setTitle('⏳ ยื่นคำขอแก้ไขข้อมูลส่วนตัวเรียบร้อยแล้ว')
        .setDescription(
          `คำขอของคุณถูกส่งไปยังห้องพิจารณาของคณะผู้บริหารแล้ว เพื่อความถูกต้องของทะเบียนประวัติ\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `👤 **ชื่อ-สกุลใหม่:** ${newData.first_name} ${newData.last_name} (${newData.nickname})\n` +
          `🏫 **ชั้นเรียน/เลขที่ใหม่:** ม.${newData.grade_class} #${newData.student_no}\n` +
          `📞 **เบอร์โทรศัพท์ใหม่:** \`${newData.phone_number}\`\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `💡 *เมื่อผู้บริหารกดอนุมัติ ระบบจะอัปเดตข้อมูลและส่งข้อความแจ้งเตือนทาง DM ทันที*`
        )
        .setColor('#F39C12')
        .setFooter({ text: 'ระบบบริการสารวัตร • โรงเรียนพระนารายณ์' });

      await interaction.editReply({ embeds: [confirmEmbed] });

      // ส่งการ์ดพิจารณาเข้าห้องผู้บริหาร
      let approvalChannel = null;
      const targetApprovalId = APPROVAL_CHANNEL_ID || '1567570916932722778';
      approvalChannel = await client.channels.fetch(targetApprovalId).catch(() => null);
      if (!approvalChannel && interaction.guild) {
        approvalChannel = interaction.guild.channels.cache.find(c =>
          c.isTextBased() && (c.name.includes('อนุมัติ') || c.name.includes('ห้องประชุมหัวหน้า') || c.name.includes('ผู้นำ-all-in-one'))
        ) || null;
      }

      if (approvalChannel) {
        const reviewEmbed = new EmbedBuilder()
          .setTitle('📋 คำขอแก้ไขข้อมูลส่วนตัวสารวัตร [รอการพิจารณา]')
          .setDescription(
            `มีสารวัตรนักเรียนยื่นขอแก้ไขข้อมูลตัวอักษร โปรดตรวจสอบความถูกต้องและดำเนินการ\n\n` +
            `👤 **ผู้ยื่นคำขอ:** <@${interaction.user.id}> (\`${interaction.user.tag}\`)\n` +
            `🏷️ **รหัสเวร:** \`[${member.duty_id || 'สารวัตร'}]\` • ผลัด: **${getShiftLabel(member.duty_day)}**\n\n` +
            `━━━━━━━━ ข้อมูลเปรียบเทียบ ━━━━━━━━\n` +
            `**ชื่อ-นามสกุล:**\n• เดิม: \`${oldData.first_name} ${oldData.last_name}\`\n👉 **ใหม่:** \`${newData.first_name} ${newData.last_name}\`\n\n` +
            `**ชื่อเล่น:**\n• เดิม: \`${oldData.nickname}\` 👉 **ใหม่:** \`${newData.nickname}\`\n\n` +
            `**ชั้นเรียน / เลขที่:**\n• เดิม: ม.\`${oldData.grade_class}\` #${oldData.student_no}\n👉 **ใหม่:** ม.\`${newData.grade_class}\` #${newData.student_no}\n\n` +
            `**เบอร์โทรศัพท์:**\n• เดิม: \`${oldData.phone_number || '-'}\` 👉 **ใหม่:** \`${newData.phone_number}\`\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━`
          )
          .setColor('#F39C12')
          .setFooter({ text: `คำขอรหัส: ${requestId} • ระบบบริหารงานสารวัตร` })
          .setTimestamp();

        if (member.profile_image_url) {
          reviewEmbed.setThumbnail(member.profile_image_url);
        }

        const actionRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`btn_approve_edit_${requestId}_${member.id}`)
            .setLabel('✅ อนุมัติการแก้ไข')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`btn_reject_edit_${requestId}_${member.id}`)
            .setLabel('❌ ปฏิเสธคำขอ')
            .setStyle(ButtonStyle.Danger)
        );

        await approvalChannel.send({ embeds: [reviewEmbed], components: [actionRow] }).catch(err => {
          logError('Send Edit Profile Approval Error', err);
        });
      }
      return;
    }

    // 👑 ผู้บริหารกดอนุมัติหรือปฏิเสธคำขอแก้ไขข้อมูลตัวอักษร
    if (interaction.isButton() && (interaction.customId.startsWith('btn_approve_edit_') || interaction.customId.startsWith('btn_reject_edit_'))) {
      const isLeader = interaction.member.permissions.has(PermissionsBitField.Flags.Administrator) ||
                       (ROLE_IDS.ADMIN && interaction.member.roles.cache.has(ROLE_IDS.ADMIN)) ||
                       interaction.member.roles.cache.has(ROLE_IDS.PRESIDENT) ||
                       interaction.member.roles.cache.has(ROLE_IDS.VICE_PRESIDENT);

      if (!isLeader) {
        await interaction.reply({
          content: '⛔ คุณไม่มีสิทธิ์ในการอนุมัติคำขอนี้ (สงวนสิทธิ์เฉพาะคณะผู้บริหารและหัวหน้างาน)',
          ephemeral: true
        });
        return;
      }

      await interaction.deferUpdate();
      const isApprove = interaction.customId.startsWith('btn_approve_edit_');
      const parts = interaction.customId.replace(isApprove ? 'btn_approve_edit_' : 'btn_reject_edit_', '').split('_');
      const requestId = parts[0];
      const memberId = parts[1];

      // ดึงข้อมูลคำขอจาก profile_edit_requests (ถ้ามี) หรืออัปเดตจาก embed
      let newFirstName = null;
      let newLastName = null;
      let newNickname = null;
      let newGradeClass = null;
      let newStudentNo = null;
      let newPhone = null;
      let targetDiscordId = null;

      try {
        const { data: reqRecord } = await supabase
          .from('profile_edit_requests')
          .select('*')
          .eq('id', requestId)
          .maybeSingle();

        if (reqRecord) {
          targetDiscordId = reqRecord.discord_id;
          newFirstName = reqRecord.new_data?.first_name;
          newLastName = reqRecord.new_data?.last_name;
          newNickname = reqRecord.new_data?.nickname;
          newGradeClass = reqRecord.new_data?.grade_class;
          newStudentNo = reqRecord.new_data?.student_no;
          newPhone = reqRecord.new_data?.phone_number;

          await supabase.from('profile_edit_requests').update({
            status: isApprove ? 'APPROVED' : 'REJECTED',
            approved_by: interaction.user.id,
            updated_at: new Date()
          }).eq('id', requestId);
        }
      } catch (e) {}

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!targetDiscordId && member) targetDiscordId = member.discord_id;

      const targetUser = targetDiscordId ? await client.users.fetch(targetDiscordId).catch(() => null) : null;

      if (isApprove) {
        if (member && newFirstName) {
          await supabase.from('members').update({
            first_name: newFirstName,
            last_name: newLastName,
            nickname: newNickname,
            grade_class: newGradeClass,
            student_no: newStudentNo,
            phone_number: newPhone,
            updated_at: new Date()
          }).eq('id', member.id);
        }

        if (targetUser) {
          const dmEmbed = new EmbedBuilder()
            .setTitle('🎉 คำขอแก้ไขข้อมูลส่วนตัวได้รับการอนุมัติแล้ว!')
            .setDescription(
              `คณะผู้บริหารได้ตรวจสอบและอนุมัติการแก้ไขข้อมูลส่วนตัวของคุณเรียบร้อยแล้ว\n\n` +
              `👤 **ชื่อ-นามสกุล:** ${newFirstName || member?.first_name} ${newLastName || member?.last_name} (${newNickname || member?.nickname})\n` +
              `🏫 **ชั้นเรียน/เลขที่:** ม.${newGradeClass || member?.grade_class} #${newStudentNo || member?.student_no}\n` +
              `📞 **เบอร์โทร:** \`${newPhone || member?.phone_number}\`\n\n` +
              `✅ บัตรดิจิทัล 3D และทำเนียบสารวัตรได้รับการอัปเดตข้อมูลใหม่แล้ว`
            )
            .setColor('#2ECC71')
            .setFooter({ text: 'ฝ่ายบริหารงานสารวัตร • โรงเรียนพระนารายณ์' });

          const cardRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel('🪪 เปิดดูบัตรประจำตัว 3D')
              .setStyle(ButtonStyle.Link)
              .setURL(`${getBaseUrl()}/card?id=${memberId}`)
          );

          await targetUser.send({ embeds: [dmEmbed], components: [cardRow] }).catch(() => {});
        }

        const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0])
          .setColor('#2ECC71')
          .setTitle('✅ [อนุมัติแล้ว] คำขอแก้ไขข้อมูลส่วนตัวสารวัตร')
          .addFields({
            name: '👑 ผลการพิจารณา',
            value: `✅ **อนุมัติเรียบร้อย** โดย <@${interaction.user.id}> เมื่อ <t:${Math.floor(Date.now() / 1000)}:R>`,
            inline: false
          });

        await interaction.editReply({
          embeds: [updatedEmbed],
          components: []
        });
      } else {
        if (targetUser) {
          const dmEmbed = new EmbedBuilder()
            .setTitle('❌ คำขอแก้ไขข้อมูลส่วนตัวไม่ผ่านการอนุมัติ')
            .setDescription(
              `คำขอแก้ไขข้อมูลส่วนตัวของคุณไม่ผ่านการอนุมัติจากคณะผู้บริหาร\n` +
              `หากมีข้อสงสัย โปรดติดต่อหัวหน้าฝ่ายบริหารงานสารวัตรนักเรียนครับ`
            )
            .setColor('#E74C3C')
            .setFooter({ text: 'ฝ่ายบริหารงานสารวัตร • โรงเรียนพระนารายณ์' });

          await targetUser.send({ embeds: [dmEmbed] }).catch(() => {});
        }

        const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0])
          .setColor('#E74C3C')
          .setTitle('❌ [ปฏิเสธแล้ว] คำขอแก้ไขข้อมูลส่วนตัวสารวัตร')
          .addFields({
            name: '👑 ผลการพิจารณา',
            value: `❌ **ปฏิเสธคำขอ** โดย <@${interaction.user.id}> เมื่อ <t:${Math.floor(Date.now() / 1000)}:R>`,
            inline: false
          });

        await interaction.editReply({
          embeds: [updatedEmbed],
          components: []
        });
      }
      return;
    }

    // -------------------------------------------------------------
    // 5.1 ระบบขออนุมัติปฏิบัติหน้าที่ (Operation / Incident Case Flow)
    // -------------------------------------------------------------
    if (interaction.isButton() && (interaction.customId === 'btn_request_inspection' || interaction.customId === 'btn_request_operation')) {
      const member = await fetchActiveMemberOrWarn(interaction);
      if (!member) return;

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('btn_insp_cat_brawl')
          .setLabel('💥 เกิดเหตุก่อวิวาท')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId('btn_insp_cat_suspicious')
          .setLabel('👁️ เหตุน่าสงสัย')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('btn_insp_cat_other')
          .setLabel('📌 เหตุผลอื่นๆ')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.reply({
        content: '🎯 **กรุณาเลือกลักษณะเหตุการณ์ที่ต้องการขอออกปฏิบัติหน้าที่:**\nเมื่อกดเลือก ระบบจะเปิดคดีฉุกเฉินทันที แจ้งเตือนผู้บังคับบัญชา และสร้างเธรดสำหรับส่งรูป/คลิปหลักฐานโดยไม่ต้องรอกรอกข้อมูล!',
        components: [row],
        ephemeral: true
      });
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('btn_insp_cat_')) {
      await interaction.deferReply({ ephemeral: true });

      const catKey = interaction.customId.replace('btn_insp_cat_', '');
      const catMap = {
        brawl: { name: '💥 เกิดเหตุก่อวิวาท', urgency: 'ด่วนมาก', color: '#E74C3C' },
        suspicious: { name: '👁️ เหตุน่าสงสัย', urgency: 'ด่วน', color: '#E67E22' },
        other: { name: '📌 เหตุผลอื่นๆ', urgency: 'ปกติ', color: '#3498DB' }
      };
      const catInfo = catMap[catKey] || catMap.other;

      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const caseId = 'CASE-' + Math.floor(1000 + Math.random() * 9000);
      const officerName = member
        ? `[${member.duty_id || 'สารวัตร'}] คุณ${member.nickname || member.first_name} (${member.first_name} ${member.last_name || ''})`.trim()
        : (interaction.member?.displayName || interaction.user.username);

      const now = new Date();
      const thaiTimeStr = now.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
      const thaiDateStr = now.toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' });
      const nowThaiStr = `${thaiDateStr} เวลา ${thaiTimeStr} น.`;

      // ค้นหาหัวหน้าเวรวันนั้น (Shift Head of Today)
      const dayOfWeek = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Bangkok' })).getDay();
      const dayMap = { 1: 'M', 2: 'T', 3: 'W', 4: 'Th', 5: 'F', 6: 'S', 0: 'S' };
      const baseDay = dayMap[dayOfWeek] || 'M';
      const targetLeadershipShifts = baseDay === 'S' ? ['S'] : [baseDay, 'S'];

      let heads = [];
      try {
        const { data: lAssignments } = await supabase
          .from('shift_leadership')
          .select('member_id')
          .in('shift_code', expandShiftCodeAliases(targetLeadershipShifts));
        const headIds = [...new Set((lAssignments || []).map(a => a.member_id).filter(Boolean))];
        if (headIds.length) {
          const { data: hList } = await supabase
            .from('members')
            .select('*')
            .in('id', headIds)
            .not('discord_id', 'is', null)
            .eq('status', 'ACTIVE');
          if (Array.isArray(hList)) heads = hList;
        }
      } catch (e) {
        console.warn('[EMERGENCY DISPATCH] Shift head lookup error:', e.message);
      }

      const pingTargets = [
        ROLE_IDS.PRESIDENT ? `<@&${ROLE_IDS.PRESIDENT}>` : null,
        ROLE_IDS.TEACHER ? `<@&${ROLE_IDS.TEACHER}>` : null,
        (ROLE_IDS.HEADS && ROLE_IDS.HEADS[baseDay]) ? `<@&${ROLE_IDS.HEADS[baseDay]}>` : null,
        ...heads.map(h => `<@${h.discord_id}>`)
      ].filter(Boolean);

      const pingContent = pingTargets.length > 0
        ? `${[...new Set(pingTargets)].join(' ')} 📢 **มีเหตุฉุกเฉิน / สารวัตรขอออกปฏิบัติหน้าที่ใหม่! (${caseId})**`
        : `@here 📢 **มีเหตุฉุกเฉิน / สารวัตรขอออกปฏิบัติหน้าที่ใหม่! (${caseId})**`;

      const initialTimeline = `• ${nowThaiStr} - 🚨 ${officerName} (<@${interaction.user.id}>) กดขอออกปฏิบัติหน้าที่ (${catInfo.name})`;

      // 1. บันทึกลง Supabase cases table ทันที (สถานะ IN_PROGRESS)
      await supabase.from('cases').insert({
        case_id: caseId,
        reporter_email: member?.email || `${interaction.user.id}@discord.local`,
        reporter_name: officerName,
        incident_date_time: now.toISOString(),
        location: 'กำลังเข้าตรวจสอบพื้นที่',
        category: catInfo.name,
        description: `[🚨 ปฏิบัติหน้าที่ฉุกเฉิน]\nประเภทเหตุ: ${catInfo.name}\nสารวัตรผู้เปิดคดี: ${officerName} (<@${interaction.user.id}>)\nวัน-เวลาเริ่ม: ${nowThaiStr}\nระดับความเร่งด่วน: ${catInfo.urgency}`,
        status: 'IN_PROGRESS',
        assigned_duty_day: member?.duty_day || baseDay,
        assigned_officer_id: member?.id || null,
        evidence_urls: [],
        resolution_notes: `[Timeline การปฏิบัติหน้าที่]\n${initialTimeline}`
      });

      // 2. ส่งคดีเข้าห้อง "แจ้งเหตุใหม่"
      const guild = interaction.guild;
      const chIncident = findChannel(guild, '🚨│แจ้งเหตุใหม่') ||
                         findChannel(guild, 'แจ้งเหตุใหม่') ||
                         findChannel(guild, '🚨│แจ้งเหตุใหม่-google-form') ||
                         (process.env.INCIDENT_CHANNEL_ID ? guild.channels.cache.get(process.env.INCIDENT_CHANNEL_ID) : null) ||
                         interaction.channel;

      const bodycamLink = buildBodycamUploadUrl({ caseId, channelId: interaction.channelId, discordId: interaction.user.id });

      let incidentMsg = null;
      let thread = null;

      if (chIncident && chIncident.isTextBased()) {
        const incidentEmbed = new EmbedBuilder()
          .setTitle(`🚨 [เปิดคดีปฏิบัติหน้าที่ฉุกเฉิน] รหัสคดี: ${caseId}`)
          .setDescription(
            `📌 **ประเภทเหตุ:** **${catInfo.name}**\n` +
            `👤 **สารวัตรผู้เปิดคดี:** ${officerName} (<@${interaction.user.id}>)\n` +
            `📅 **วัน-เวลา:** ${nowThaiStr}\n` +
            `⚡ **ความเร่งด่วน:** ${catInfo.urgency}\n` +
            `📍 **สถานที่:** กำลังเข้าตรวจสอบพื้นที่\n` +
            `📊 **สถานะ:** 🚨 **กำลังปฏิบัติหน้าที่ (IN_PROGRESS)**\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `🔔 **แจ้งเตือน:** ประธาน, คุณครูที่ปรึกษา และหัวหน้าเวรวัน${DAY_NAMES[baseDay] || baseDay}\n` +
            `👉 ดูรายละเอียด สั่งการ หรือติดตามการส่งหลักฐานสดได้ในเธรดด้านล่าง`
          )
          .setColor(catInfo.color)
          .setFooter({ text: `SARAWAT EMERGENCY DISPATCH • ${caseId}` })
          .setTimestamp();

        incidentMsg = await chIncident.send({
          content: pingContent,
          embeds: [incidentEmbed]
        }).catch(() => null);

        if (incidentMsg && incidentMsg.startThread) {
          thread = await incidentMsg.startThread({
            name: `ปฏิบัติหน้าที่ [${caseId}] - ${catInfo.name}`.slice(0, 100),
            autoArchiveDuration: 1440
          }).catch(() => null);

          if (thread) {
            const prominentBannerEmbed = new EmbedBuilder()
              .setTitle(`📸 กรุณาส่งรูปถ่ายหรือคลิปวิดีโอหลักฐานเบื้องต้นเข้ามาก่อน!`)
              .setDescription(
                `# ⚠️ ข้อความสำคัญจากศูนย์บัญชาการ\n\n` +
                `📸 **กรุณาส่งรูปถ่ายหรือคลิปวิดีโอหลักฐานเบื้องต้นเข้ามาก่อน!**\n` +
                `• รองรับทั้ง **รูปภาพ (JPG/PNG)** และ **คลิปวิดีโอ (MP4/MOV)**\n` +
                `• สามารถแนบไฟล์ส่งเข้ามาในเธรดนี้ได้ทันที หรืออัปโหลดผ่านเว็บ\n` +
                `• ไฟล์ทั้งหมดจะถูกบันทึกลงใน **Google Drive** และซิงค์แสดงผลบน **Web Dashboard** แบบ Real-time\n\n` +
                `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
                `🏁 **เมื่อปฏิบัติหน้าที่เสร็จสิ้นแล้ว:**\n` +
                `ให้กดปุ่ม **"✅ ทำการปฏิบัติเสร็จสิ้น"** ด้านล่าง เพื่อกรอกสรุปหัวข้อเรื่องและรายละเอียดผลการปฏิบัติหน้าที่\n` +
                `*(สามารถส่งไฟล์หลักฐานเพิ่มเติมในเธรดนี้ได้ตลอดเวลา)*`
              )
              .setColor('#E67E22')
              .setFooter({ text: `SARAWAT-BOT • ระบบรายงานเหตุฉุกเฉิน • ${caseId}` });

            const threadActionRow = new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setCustomId(`btn_complete_duty_${caseId}`)
                .setLabel('✅ ทำการปฏิบัติเสร็จสิ้น')
                .setStyle(ButtonStyle.Success),
              new ButtonBuilder()
                .setStyle(ButtonStyle.Link)
                .setURL(bodycamLink)
                .setLabel('📹 อัปโหลดหลักฐาน/คลิปผ่านเว็บ')
            );

            await thread.send({
              content: `🚨 <@${interaction.user.id}> **เริ่มเปิดคดีปฏิบัติหน้าที่แล้ว! โปรดส่งหลักฐานและรายงานสถานะด้านล่าง:**`,
              embeds: [prominentBannerEmbed],
              components: [threadActionRow]
            }).catch(() => {});
          }
        }
      }

      // 3. แจ้งเตือนสารวัตรผู้ขอ พร้อมส่งลิงก์เธรด
      const threadUrl = (thread && guild) ? `https://discord.com/channels/${guild.id}/${thread.id}` : null;
      const chName = chIncident ? chIncident.name : 'แจ้งเหตุใหม่';

      const replyEmbed = new EmbedBuilder()
        .setTitle(`🚨 เปิดคดีปฏิบัติหน้าที่ [${caseId}] สำเร็จ`)
        .setDescription(
          `📌 **ประเภทเหตุ:** ${catInfo.name}\n` +
          `⏰ **วัน-เวลา:** ${nowThaiStr}\n` +
          `🏢 ระบบได้นำเรื่องสร้างคดีในห้อง **#${chName}** เรียบร้อยแล้ว\n` +
          `🔔 ส่งการแจ้งเตือนไปยังประธาน คุณครูที่ปรึกษา และหัวหน้าเวรวัน${DAY_NAMES[baseDay] || baseDay} แล้ว\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `📸 **ขั้นตอนสำคัญ: กรุณาส่งรูปถ่ายหรือคลิปวิดีโอหลักฐานเบื้องต้นเข้ามาก่อน!**\n` +
          (threadUrl ? `• ส่งรูปภาพหรือคลิปวิดีโอใน [เธรดปฏิบัติหน้าที่ ${caseId}](${threadUrl})\n` : '') +
          `• หรือกดปุ่มอัปโหลดไฟล์หลักฐาน/คลิปเข้าสู่ Google Drive ด้านล่าง\n` +
          `• เมื่อเสร็จสิ้นภารกิจ ให้กดปุ่ม **"✅ ทำการปฏิบัติเสร็จสิ้น"** ในเธรดเพื่อกรอกหัวข้อและรายละเอียดสรุปผล`
        )
        .setColor(catInfo.color)
        .setFooter({ text: `SARAWAT-BOT • ระบบปฏิบัติการฉุกเฉิน • ${caseId}` });

      const replyRow = new ActionRowBuilder();
      if (threadUrl) {
        replyRow.addComponents(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setURL(threadUrl)
            .setLabel('💬 ไปยังเธรดส่งหลักฐาน')
        );
      }
      replyRow.addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(bodycamLink)
          .setLabel('📹 อัปโหลดหลักฐาน/คลิปผ่านเว็บ')
      );

      await interaction.editReply({
        embeds: [replyEmbed],
        components: [replyRow]
      });

      return;
    }

    // -------------------------------------------------------------
    // 5.1.1 เมื่อสารวัตรกดปุ่ม "✅ ทำการปฏิบัติเสร็จสิ้น"
    // -------------------------------------------------------------
    if (interaction.isButton() && interaction.customId.startsWith('btn_complete_duty_')) {
      const caseId = interaction.customId.replace('btn_complete_duty_', '');

      const modal = new ModalBuilder()
        .setCustomId(`modal_complete_duty_${caseId}`)
        .setTitle(`เสร็จสิ้นภารกิจ ${caseId}`.slice(0, 45));

      const topicInput = new TextInputBuilder()
        .setCustomId('input_duty_topic')
        .setLabel('หัวข้อเรื่อง / สรุปเหตุการณ์')
        .setPlaceholder('เช่น ระงับเหตุนักเรียนมีปากเสียงหลังอาคาร 3')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const detailsInput = new TextInputBuilder()
        .setCustomId('input_duty_details')
        .setLabel('รายละเอียดผลการปฏิบัติหน้าที่')
        .setPlaceholder('ระบุสิ่งที่พบ การว่ากล่าวตักเตือน ของกลาง หรือผลการดำเนินการ...')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(topicInput),
        new ActionRowBuilder().addComponents(detailsInput)
      );

      await interaction.showModal(modal);
      return;
    }

    // -------------------------------------------------------------
    // 5.1.2 เมื่อส่งแบบฟอร์ม "เสร็จสิ้นภารกิจ" (บันทึกผลการปฏิบัติ)
    // -------------------------------------------------------------
    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_complete_duty_')) {
      await interaction.deferReply({ ephemeral: false });
      const caseId = interaction.customId.replace('modal_complete_duty_', '');
      const topic = interaction.fields.getTextInputValue('input_duty_topic').trim();
      const details = interaction.fields.getTextInputValue('input_duty_details').trim();

      const { data: currentCase } = await supabase.from('cases').select('*').eq('case_id', caseId).maybeSingle();
      const { data: member } = await supabase.from('members').select('*').eq('discord_id', interaction.user.id).maybeSingle();
      const officerName = member ? `[${member.duty_id || 'สารวัตร'}] คุณ${member.nickname || member.first_name} (${member.first_name} ${member.last_name || ''})`.trim() : (interaction.member?.displayName || interaction.user.username);

      const now = new Date();
      const thaiTimeStr = now.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
      const thaiDateStr = now.toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' });
      const nowThaiStr = `${thaiDateStr} เวลา ${thaiTimeStr} น.`;

      const completionTimeline = `• ${nowThaiStr} - ✅ ${officerName} (<@${interaction.user.id}>) บันทึกผลการปฏิบัติหน้าที่เสร็จสิ้น\n` +
        `  - หัวข้อเรื่อง: ${topic}\n` +
        `  - รายละเอียดผล: ${details}`;

      const updatedNotes = (currentCase?.resolution_notes ? currentCase.resolution_notes + '\n' : '') + completionTimeline;

      await supabase.from('cases').update({
        status: 'RESOLVED',
        description: `${currentCase?.description || ''}\n\n📋 **สรุปเรื่อง:** ${topic}\n📝 **รายละเอียด:** ${details}`,
        resolution_notes: updatedNotes
      }).eq('case_id', caseId);

      const finishEmbed = new EmbedBuilder()
        .setTitle(`🏁 [บันทึกผลการปฏิบัติหน้าที่เสร็จสิ้น] คดี: ${caseId}`)
        .setDescription(
          `📋 **หัวข้อเรื่อง:** **${topic}**\n\n` +
          `📝 **รายละเอียดผลการปฏิบัติหน้าที่:**\n${details}\n\n` +
          `👤 **ผู้บันทึก:** ${officerName} (<@${interaction.user.id}>)\n` +
          `⏰ **เวลาเสร็จสิ้น:** ${nowThaiStr}\n` +
          `📊 **สถานะคดี:** ✅ **เสร็จสิ้น (RESOLVED)**\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `📁 *ข้อมูลผลการปฏิบัติและไฟล์หลักฐานทั้งหมด ถูกบันทึกเข้าสารบบคดีและซิงค์ไปยัง Web Dashboard และ Google Drive เรียบร้อยแล้ว*\n` +
          `*(ท่านยังสามารถส่งภาพถ่าย/คลิปเพิ่มเติมในเธรดนี้ได้เสมอ หากมีหลักฐานเพิ่มเติม)*`
        )
        .setColor('#2ECC71')
        .setFooter({ text: `SARAWAT CASE RESOLVED • ${caseId}` })
        .setTimestamp();

      const finishRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(`${getWebDashboardUrl()}/`)
          .setLabel('🌐 ดูคดีใน Web Dashboard'),
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(buildBodycamUploadUrl({ caseId, channelId: interaction.channelId, discordId: interaction.user.id }))
          .setLabel('📹 เพิ่มหลักฐาน/คลิป Bodycam')
      );

      await interaction.editReply({
        embeds: [finishEmbed],
        components: [finishRow]
      });
      return;
    }

    if (interaction.isModalSubmit() && (interaction.customId.startsWith('modal_request_insp_') || interaction.customId === 'modal_request_inspection')) {
      await interaction.deferReply({ ephemeral: true });

      const target = interaction.fields.getTextInputValue('input_insp_target').trim();
      const reason = interaction.fields.getTextInputValue('input_insp_reason').trim();
      const officers = interaction.fields.getTextInputValue('input_insp_officers')?.trim() || '-';
      const urgency = interaction.fields.getTextInputValue('input_insp_urgency')?.trim() || 'ปกติ';

      let catName = 'ขออนุมัติปฏิบัติหน้าที่';
      if (interaction.customId.includes('brawl')) catName = 'เกิดเหตุก่อวิวาท';
      else if (interaction.customId.includes('suspicious')) catName = 'เหตุน่าสงสัย';
      else if (interaction.customId.includes('other')) catName = 'เหตุผลอื่นๆ';

      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const caseId = 'CASE-' + Math.floor(1000 + Math.random() * 9000);
      const officerName = member ? `[${member.duty_id || 'สารวัตร'}] ${member.first_name} (${member.nickname})` : interaction.user.username;

      // 1. บันทึกลง Supabase cases table (เป็นประเภท 'คำขออนุมัติ')
      await supabase.from('cases').insert({
        case_id: caseId,
        reporter_email: member?.email || `${interaction.user.id}@discord.local`,
        reporter_name: officerName,
        incident_date_time: new Date().toISOString(),
        location: target,
        category: `คำขออนุมัติ: ${catName}`,
        description: `[คำขออนุมัติปฏิบัติหน้าที่]\nประเภทคำขอ: ${catName}\nสถานที่: ${target}\nรายละเอียด: ${reason}\nผู้ร่วมปฏิบัติ: ${officers}\nความเร่งด่วน: ${urgency}\nผู้ขอ: <@${interaction.user.id}>`,
        status: 'PENDING_APPROVAL',
        assigned_duty_day: member?.duty_day || null,
        assigned_officer_id: member?.id || null
      });

      // 2. ส่งคดีเข้าห้อง "แจ้งเหตุใหม่"
      const guild = interaction.guild;
      const chIncident = findChannel(guild, '🚨│แจ้งเหตุใหม่-google-form') ||
                         findChannel(guild, 'แจ้งเหตุใหม่') ||
                         findChannel(guild, '🚨│แจ้งเหตุใหม่') ||
                         (process.env.INCIDENT_CHANNEL_ID ? guild.channels.cache.get(process.env.INCIDENT_CHANNEL_ID) : null) ||
                         findChannel(guild, '👑│ผู้นำ-all-in-one') ||
                         interaction.channel;

      const bodycamLink = buildBodycamUploadUrl({ caseId, channelId: interaction.channelId, discordId: interaction.user.id });

      let incidentMsg = null;
      let thread = null;

      if (chIncident) {
        const isUrgent = urgency.includes('ด่วน') || catName.includes('วิวาท');
        const embed = new EmbedBuilder()
          .setTitle(`🚨 [คำขออนุมัติปฏิบัติหน้าที่] รหัสคดี: ${caseId}`)
          .setDescription(
            `📌 **ประเภทคำขอ:** คำขออนุมัติ (${catName})\n\n` +
            `👤 **ผู้ยื่นคำขอ:** ${officerName} (<@${interaction.user.id}>)\n` +
            `📍 **สถานที่/จุดเกิดเหตุ:** ${target}\n` +
            `🎯 **รายละเอียด/พฤติการณ์:** ${reason}\n` +
            `👥 **ผู้ร่วมปฏิบัติ:** ${officers}\n` +
            `⚡ **ระดับความเร่งด่วน:** ${urgency}\n` +
            `📊 **สถานะ:** ⏳ รอยื่นหลักฐาน & รอผู้บังคับบัญชาวินิจฉัยคำสั่งการ\n\n` +
            `⚠️ *สารวัตรผู้ขอกรุณาส่งหลักฐาน (ภาพถ่าย/คลิป) เข้ามาในเธรดเพื่อให้ผู้บังคับบัญชาใช้วินิจฉัยก่อนอนุมัติ*`
          )
          .setColor(isUrgent ? '#E74C3C' : '#E67E22')
          .setFooter({ text: `SARAWAT-BOT • ระบบคำขออนุมัติปฏิบัติ • ${new Date().toLocaleTimeString('th-TH')}` });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`btn_approve_insp_${caseId}`)
            .setLabel('✅ อนุมัติปฏิบัติ')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`btn_reject_insp_${caseId}`)
            .setLabel('❌ ไม่อนุมัติ')
            .setStyle(ButtonStyle.Danger)
        );

        const pingContent = (ROLE_IDS.PRESIDENT && ROLE_IDS.VICE_PRESIDENT)
          ? `<@&${ROLE_IDS.PRESIDENT}> <@&${ROLE_IDS.VICE_PRESIDENT}> 📢 มีคำขออนุมัติปฏิบัติใหม่ (${caseId})`
          : `@here 📢 มีคำขออนุมัติปฏิบัติใหม่ (${caseId})`;

        incidentMsg = await chIncident.send({
          content: pingContent,
          embeds: [embed],
          components: [row]
        }).catch(() => null);

        // สร้างเธรดในห้องแจ้งเหตุใหม่สำหรับส่งหลักฐานและวินิจฉัยคดี
        if (incidentMsg && incidentMsg.startThread) {
          thread = await incidentMsg.startThread({
            name: `หลักฐาน-วินิจฉัย [${caseId}]`.slice(0, 100),
            autoArchiveDuration: 1440
          }).catch(() => null);

          if (thread) {
            await thread.send({
              content: `📸 <@${interaction.user.id}> **กรุณาส่งไฟล์ภาพถ่าย คลิปเหตุการณ์ หรือหลักฐานประกอบคำขออนุมัติในเธรดนี้**\n` +
                       `เพื่อให้ผู้บังคับบัญชาใช้วินิจฉัยก่อนอนุมัติการปฏิบัติหน้าที่ครับ (หรืออัปโหลดผ่านเว็บด้านล่าง)`,
              components: [
                new ActionRowBuilder().addComponents(
                  new ButtonBuilder()
                    .setStyle(ButtonStyle.Link)
                    .setURL(bodycamLink)
                    .setLabel('📹 อัปโหลดหลักฐาน/คลิปผ่านเว็บ')
                )
              ]
            }).catch(() => {});
          }
        }
      }

      // 3. แจ้งเตือนสารวัตรผู้ขอ พร้อมระบุให้ส่งหลักฐานเพื่อให้ผู้ให้คำอนุมัติวินิจฉัยก่อน
      const threadUrl = thread ? `https://discord.com/channels/${guild.id}/${thread.id}` : null;
      const chName = chIncident ? chIncident.name : 'แจ้งเหตุใหม่';

      const replyEmbed = new EmbedBuilder()
        .setTitle(`📋 ยื่นคำขออนุมัติปฏิบัติ [${caseId}] สำเร็จ`)
        .setDescription(
          `📌 **ประเภทคำขอ:** ${catName}\n` +
          `📍 **สถานที่:** ${target}\n` +
          `🏢 ระบบได้นำเรื่องสร้างคดีในห้อง **#${chName}** เรียบร้อยแล้ว\n\n` +
          `📸 **ขั้นตอนสำคัญ: กรุณาส่งหลักฐานประกอบการวินิจฉัย**\n` +
          `เพื่อให้ผู้บังคับบัญชาใช้วินิจฉัยก่อนอนุมัติ กรุณาส่งภาพถ่ายหรือคลิปหลักฐานเบื้องต้น:\n` +
          (threadUrl ? `• ส่งรูปภาพหรือพิมพ์ข้อมูลใน [เธรดหลักฐานคดี ${caseId}](${threadUrl})\n` : '') +
          `• หรือกดปุ่มด้านล่างเพื่ออัปโหลดไฟล์หลักฐาน/คลิปเข้าสู่ระบบ`
        )
        .setColor('#3498DB')
        .setFooter({ text: 'SARAWAT-BOT • ระบบคำขออนุมัติปฏิบัติหน้าที่' });

      const replyRow = new ActionRowBuilder();
      if (threadUrl) {
        replyRow.addComponents(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setURL(threadUrl)
            .setLabel('💬 ไปยังเธรดส่งหลักฐาน')
        );
      }
      replyRow.addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(bodycamLink)
          .setLabel('📹 อัปโหลดหลักฐาน/คลิป')
      );

      await interaction.editReply({
        embeds: [replyEmbed],
        components: [replyRow]
      });

      // ส่ง DM เตือนสารวัตรผู้ขอด้วย
      await interaction.user.send({
        content: `📢 <@${interaction.user.id}> คำขออนุมัติปฏิบัติ **${caseId}** ถูกสร้างแล้ว กรุณาส่งหลักฐานเพื่อให้ผู้บังคับบัญชาวินิจฉัยก่อน`,
        embeds: [replyEmbed],
        components: [replyRow]
      }).catch(() => {});

      return;
    }

  return UNHANDLED;
}

module.exports = { handleProfileEditAndDutyInteractions };
