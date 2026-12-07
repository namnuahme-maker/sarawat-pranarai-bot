const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

async function handleVerifyInteractions(interaction, ctx) {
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

  async function linkPreActivatedMemberToDiscord(interaction, member, effectiveDutyDay) {
    if (!interaction.deferred && !interaction.replied) {
      await interaction.deferUpdate();
    }

    const isTeacher = member.role === 'TEACHER';
    const resolvedDay = isTeacher ? 'ALL' : (effectiveDutyDay || member.duty_day || 'M');
    const resolvedDutyId = isTeacher ? null : (member.duty_id || await getNextAvailableDutyId(supabase, resolvedDay));

    await supabase
      .from('members')
      .update({ discord_id: null })
      .eq('discord_id', interaction.user.id)
      .neq('id', member.id);

    await supabase
      .from('members')
      .update({
        discord_id: interaction.user.id,
        duty_day: resolvedDay,
        duty_id: resolvedDutyId,
        status: 'ACTIVE',
        updated_at: new Date()
      })
      .eq('id', member.id);

    if (interaction.guild) {
      try {
        const gm = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
        if (gm && typeof gm.roles?.add === 'function') {
          if (typeof gm.setNickname === 'function') {
            const newNick = isTeacher
              ? `[ครูที่ปรึกษา] ${member.nickname} (${member.first_name})`
              : `[${resolvedDutyId || 'สารวัตร'}] ${member.nickname} (${member.first_name})`;
            await gm.setNickname(newNick.slice(0, 32)).catch(() => {});
          }
          const rolesToAdd = isTeacher
            ? [ROLE_IDS.VERIFIED, ROLE_IDS.TEACHER].filter(Boolean)
            : [ROLE_IDS.VERIFIED, ...getDutyRoles(resolvedDay)];
          if (member.role === 'ADMIN' && ROLE_IDS.ADMIN) rolesToAdd.push(ROLE_IDS.ADMIN);
          if (member.role === 'TEACHER' && ROLE_IDS.TEACHER) rolesToAdd.push(ROLE_IDS.TEACHER);
          if (member.role === 'PRESIDENT' && ROLE_IDS.PRESIDENT) rolesToAdd.push(ROLE_IDS.PRESIDENT);
          if (member.role === 'VICE_PRESIDENT' && ROLE_IDS.VICE_PRESIDENT) rolesToAdd.push(ROLE_IDS.VICE_PRESIDENT);
          rolesToAdd.push(...await getLeadershipRoleIdsForMember(member.id));
          const validRoles = rolesToAdd.filter(rid => rid && interaction.guild.roles.cache.has(rid));
          if (validRoles.length > 0) await gm.roles.add(validRoles).catch(() => {});
          if (ROLE_IDS.UNVERIFIED && gm.roles.cache.has(ROLE_IDS.UNVERIFIED)) {
            await gm.roles.remove(ROLE_IDS.UNVERIFIED).catch(() => {});
          }
        }
      } catch (e) {
        console.warn('[VERIFY LINK ACTIVE] Role sync notice:', e.message);
      }
    }

    const linkedEmbed = new EmbedBuilder()
      .setTitle('✅ เชื่อมต่อบัญชี Discord สำเร็จแล้ว!')
      .setColor('#2ECC71')
      .setDescription(
        `ยินดีต้อนรับ **${member.first_name} ${member.last_name} (${member.nickname || '-'})**!\n` +
        `ชื่อของคุณได้รับการเปิดใช้งาน (**ACTIVE**) จากระบบกลางเรียบร้อยแล้ว ไม่ต้องรออนุมัติซ้ำ:\n\n` +
        `🆔 **รหัสเวร:** \`[${isTeacher ? 'ครู' : (resolvedDutyId || '-')}]\`\n` +
        `📅 **สังกัดเวร:** **${isTeacher ? 'ครูที่ปรึกษา (ทุกวัน)' : getShiftLabel(resolvedDay)}**\n` +
        `🟢 **สถานะ:** ACTIVE พร้อมปฏิบัติหน้าที่ทันที\n\n` +
        `*(หากต้องการอัปโหลดหรือเปลี่ยนรูปถ่ายทำบัตร 3D สามารถกดปุ่มแก้ไขข้อมูลในห้อง #🛎️│บริการสารวัตร ได้ทันทีครับ)*`
      )
      .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์' });

    const cardRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel('🪪 เปิดดูบัตรประจำตัว 3D')
        .setStyle(ButtonStyle.Link)
        .setURL(`${getWebDashboardUrl()}/card-studio?id=${member.id}`)
    );

    await interaction.editReply({ embeds: [linkedEmbed], components: [cardRow], content: null });
  }

    if (interaction.isButton() && interaction.customId === 'btn_start_verify') {
      await interaction.deferReply({ ephemeral: true });
      // ตรวจสอบว่าบัญชีนี้ได้รับการอนุมัติเป็นสารวัตรอยู่แล้วหรือไม่
      const { data: existingActive } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .eq('status', 'ACTIVE')
        .maybeSingle();

      if (existingActive) {
        const isTeacher = existingActive.role === 'TEACHER';
        const { data: existingLeadership = [] } = await supabase.from('shift_leadership').select('shift_code, position').eq('member_id', existingActive.id);
        const shiftRoleLabel = existingLeadership.map(a => `${a.position === 'HEAD' ? 'หัวหน้าเวร' : 'รองหัวหน้าเวร'} (${canonicalShiftCode(a.shift_code)})`).join(' • ');
        const roleLabel = isTeacher ? '👨‍🏫 ครูที่ปรึกษา' :
                          (existingActive.role === 'ADMIN' ? '⚡ ผู้ดูแลระบบ' :
                          (existingActive.role === 'PRESIDENT' ? '👑 ประธานสารวัตร' :
                          (existingActive.role === 'VICE_PRESIDENT' ? '🎖️ รองประธานสารวัตร' : (shiftRoleLabel || 'สารวัตรประจำเวร'))));
        const dutyText = isTeacher ? 'ครูที่ปรึกษางานสารวัตร (ทุกวัน/ทุกผลัด)' : getShiftLabel(existingActive.duty_day);
        await interaction.editReply({
          content: `✅ คุณได้รับการยืนยันตัวตนและอนุมัติในระบบแล้ว:\n` +
                   `• ชื่อ: ${existingActive.first_name} ${existingActive.last_name} (${existingActive.nickname})\n` +
                   `• ตำแหน่ง: ${roleLabel}\n` +
                   `• สังกัด/เวร: ${dutyText}\n\n` +
                   `*(หากต้องการอัปเดตรูปถ่ายทำบัตร สามารถส่งรูปใหม่เข้ามาในช่องนี้ได้ตลอดเวลาครับ)*`
        });
        return;
      }

      // 🌟 ขั้นตอนที่ 1: ให้เลือกระหว่าง [🎒 สารวัตรนักเรียน] หรือ [👨‍🏫 ครูที่ปรึกษา]
      const chooseRoleEmbed = new EmbedBuilder()
        .setTitle('🛡️ เลือกประเภทการลงทะเบียนสารวัตร')
        .setDescription(
          'ยินดีต้อนรับสู่ระบบบริหารงานสารวัตรนักเรียน โรงเรียนพระนารายณ์\n\n' +
          'โปรดเลือกประเภทผู้ใช้งานของคุณ เพื่อเข้าสู่แบบฟอร์มลงทะเบียนที่เหมาะสม:\n\n' +
          '• **[🎒 สารวัตรนักเรียน]** สำหรับนักเรียนที่ปฏิบัติหน้าที่สารวัตรประจำวัน\n' +
          '• **[👨‍🏫 ครูที่ปรึกษา]** สำหรับคณะครูและอาจารย์ที่ปรึกษางานสารวัตรนักเรียน'
        )
        .setColor('#3498DB')
        .setFooter({ text: 'ฝ่ายบริหารงานสารวัตรนักเรียน • โรงเรียนพระนารายณ์' });

      const chooseRoleRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('btn_reg_choose_student')
          .setLabel('🎒 สารวัตรนักเรียน (นักเรียน)')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('btn_reg_choose_teacher')
          .setLabel('👨‍🏫 ครูที่ปรึกษา (คุณครู)')
          .setStyle(ButtonStyle.Success)
      );

      await interaction.editReply({
        embeds: [chooseRoleEmbed],
        components: [chooseRoleRow]
      });
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_reg_choose_student') {
      // 1. ค้นหารายชื่อสารวัตรที่ยังไม่เคยผูกไอดี Discord ในระบบ
      const { data: unlinkedMembers } = await supabase
        .from('members')
        .select('*')
        .is('discord_id', null)
        .in('status', ['PENDING_APPROVAL', 'ACTIVE'])
        .order('grade_class', { ascending: true })
        .order('student_no', { ascending: true })
        .order('first_name', { ascending: true })
        .limit(24);

      // ถ้าในระบบยังไม่มีรายชื่อสารวัตรเดิมเลย ให้เปิด Modal กรอกข้อมูลใหม่ทันที
      if (!unlinkedMembers || unlinkedMembers.length === 0) {
        const modal = new ModalBuilder()
          .setCustomId('modal_new_member')
          .setTitle('📝 แบบฟอร์มลงทะเบียนสารวัตรใหม่');

        const nameInput = new TextInputBuilder()
          .setCustomId('input_full_name')
          .setLabel('ชื่อจริง-นามสกุล (มี นาย/นาง/นางสาว ติดชื่อ)')
          .setPlaceholder('เช่น นายสมชาย ใจดี หรือ นางสาวสมหญิง รักเรียน')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const nicknameInput = new TextInputBuilder()
          .setCustomId('input_nickname')
          .setLabel('ชื่อเล่น')
          .setPlaceholder('เช่น น้ำเหนือ, ปัน, นน')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const classInput = new TextInputBuilder()
          .setCustomId('input_class')
          .setLabel('ระดับชั้น (เช่น 6/7, 4/10 ไม่ต้องใส่ ม.)')
          .setPlaceholder('เช่น 6/7, 4/10, 5/2 (ห้ามใส่ ม.)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const noInput = new TextInputBuilder()
          .setCustomId('input_no')
          .setLabel('เลขที่')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const phoneInput = new TextInputBuilder()
          .setCustomId('input_phone')
          .setLabel('เบอร์โทรศัพท์ (เช่น 0891234567)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        modal.addComponents(
          new ActionRowBuilder().addComponents(nameInput),
          new ActionRowBuilder().addComponents(nicknameInput),
          new ActionRowBuilder().addComponents(classInput),
          new ActionRowBuilder().addComponents(noInput),
          new ActionRowBuilder().addComponents(phoneInput)
        );

        await interaction.showModal(modal);
        return;
      }

      // สร้างตัวเลือก Dropdown (Select Menu): ตัวเลือกแรกคือ "➕ ไม่มีรายชื่อของฉัน (เพิ่มข้อมูลใหม่)"
      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId('select_member_identity')
        .setPlaceholder('🔍 เลือกรหัส / รายชื่อของคุณ หรือเลือกเพิ่มข้อมูลใหม่...')
        .addOptions([
          {
            label: '➕ ไม่มีรายชื่อของฉัน (เพิ่มข้อมูลใหม่)',
            value: 'action_add_new_member',
            description: 'หากไม่พบรายชื่อในระบบ คลิกที่นี่เพื่อกรอกข้อมูลด้วยตนเอง',
            emoji: '➕'
          },
          ...unlinkedMembers.slice(0, 24).map(m => {
            const classText = m.grade_class ? `ม.${m.grade_class}` : '-';
            const noText = m.student_no ? `เลขที่ ${m.student_no}` : '';
            const dutyText = m.duty_day ? `[เวร ${getShiftLabel(m.duty_day) || m.duty_day}]` : '';
            const desc = `${classText} ${noText} ${dutyText}`.trim().slice(0, 100) || 'สารวัตรนักเรียน';
            const fullName = `${m.first_name} ${m.last_name}`.trim();
            const nickPart = (m.nickname && m.nickname !== '-') ? ` (${m.nickname})` : '';
            const label = `${fullName}${nickPart}`.slice(0, 100);
            return {
              label,
              value: m.id,
              description: desc,
              emoji: '👤'
            };
          })
        ]);

      const selectRow = new ActionRowBuilder().addComponents(selectMenu);
      const cancelRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('btn_start_verify')
          .setLabel('↩️ ย้อนกลับไปเลือกประเภท')
          .setStyle(ButtonStyle.Secondary)
      );

      const embed = new EmbedBuilder()
        .setTitle('🛡️ [ขั้นตอนที่ 1/3] เลือกรายชื่อสารวัตรของคุณ')
        .setColor('#3498DB')
        .setDescription(
          'โปรดตรวจสอบและเลือกรายชื่อของคุณจากเมนูด้านล่างนี้:\n\n' +
          '• **หากพบรายชื่อของคุณ:** ให้กดเลือกชื่อของคุณเพื่อตรวจสอบข้อมูลและยืนยันตัวตน\n' +
          '• **หากยังไม่มีรายชื่อของคุณ:** ให้เลือก **"➕ ไม่มีรายชื่อของฉัน (เพิ่มข้อมูลใหม่)"** เพื่อกรอกข้อมูลใหม่ด้วยตนเอง\n\n' +
          '━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
          '🔹 **สถานะขั้นตอน:** 🟩⬜⬜ (ขั้นตอนที่ 1 จาก 3)'
        )
        .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์ (เฉพาะคุณที่มองเห็น)' });

      await interaction.update({
        embeds: [embed],
        components: [selectRow, cancelRow],
        content: null
      });
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_reg_choose_teacher') {
      const modal = new ModalBuilder()
        .setCustomId('modal_teacher_register')
        .setTitle('👨‍🏫 แบบฟอร์มลงทะเบียนครูที่ปรึกษา');

      const nameInput = new TextInputBuilder()
        .setCustomId('input_teacher_full_name')
        .setLabel('ชื่อจริง-นามสกุล (ระบุคำนำหน้าชื่อ)')
        .setPlaceholder('เช่น นายสมศักดิ์ สุขใจ หรือ นางสาวพัชรี มีสุข')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const nicknameInput = new TextInputBuilder()
        .setCustomId('input_teacher_nickname')
        .setLabel('ชื่อเล่น หรือ ชื่อที่ให้เรียก')
        .setPlaceholder('เช่น ครูหนึ่ง, ครูกบ, ครูบอย')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const deptInput = new TextInputBuilder()
        .setCustomId('input_teacher_dept')
        .setLabel('กลุ่มสาระการเรียนรู้ / กลุ่มงานที่สังกัด')
        .setPlaceholder('เช่น ภาษาไทย, กิจการนักเรียน, วิทยาศาสตร์')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const phoneInput = new TextInputBuilder()
        .setCustomId('input_teacher_phone')
        .setLabel('เบอร์โทรศัพท์ติดต่อ')
        .setPlaceholder('เช่น 0891234567')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(nameInput),
        new ActionRowBuilder().addComponents(nicknameInput),
        new ActionRowBuilder().addComponents(deptInput),
        new ActionRowBuilder().addComponents(phoneInput)
      );

      await interaction.showModal(modal);
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'select_member_identity') {
      const selectedValue = interaction.values[0];

      if (selectedValue === 'action_add_new_member') {
        const modal = new ModalBuilder()
          .setCustomId('modal_new_member')
          .setTitle('📝 แบบฟอร์มเพิ่มชื่อสารวัตรใหม่');

        const nameInput = new TextInputBuilder()
          .setCustomId('input_full_name')
          .setLabel('ชื่อจริง-นามสกุล (มี นาย/นาง/นางสาว ติดชื่อ)')
          .setPlaceholder('เช่น นายสมชาย ใจดี หรือ นางสาวสมหญิง รักเรียน')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const nicknameInput = new TextInputBuilder()
          .setCustomId('input_nickname')
          .setLabel('ชื่อเล่น')
          .setPlaceholder('เช่น น้ำเหนือ, ปัน, นน')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const classInput = new TextInputBuilder()
          .setCustomId('input_class')
          .setLabel('ระดับชั้น (เช่น 6/7, 4/10 ไม่ต้องใส่ ม.)')
          .setPlaceholder('เช่น 6/7, 4/10, 5/2 (ห้ามใส่ ม.)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const noInput = new TextInputBuilder()
          .setCustomId('input_no')
          .setLabel('เลขที่')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const phoneInput = new TextInputBuilder()
          .setCustomId('input_phone')
          .setLabel('เบอร์โทรศัพท์ (เช่น 0891234567)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        modal.addComponents(
          new ActionRowBuilder().addComponents(nameInput),
          new ActionRowBuilder().addComponents(nicknameInput),
          new ActionRowBuilder().addComponents(classInput),
          new ActionRowBuilder().addComponents(noInput),
          new ActionRowBuilder().addComponents(phoneInput)
        );

        await interaction.showModal(modal);
        return;
      }

      const { data: member } = await supabase.from('members').select('*').eq('id', selectedValue).single();

      // ตรวจสอบข้อมูลส่วนตัวที่ยังขาด (กรณีเพิ่มจากเว็บโดยเว้นว่างไว้)
      const missingNick = !member.nickname || member.nickname === '-';
      const missingPhone = !member.phone_number || member.phone_number === '-';
      const missingClass = !member.grade_class || member.grade_class === '-';
      const missingNo = !member.student_no || member.student_no === 0;

      if (missingNick || missingPhone || missingClass || missingNo) {
        const completeModal = new ModalBuilder()
          .setCustomId(`modal_complete_member_${member.id}`)
          .setTitle('📝 ระบุข้อมูลเพิ่มเติมเพื่อยืนยัน');

        if (missingNick) {
          const nickInput = new TextInputBuilder()
            .setCustomId('input_nickname')
            .setLabel('ชื่อเล่น (เช่น น้ำเหนือ, ปัน, นน)')
            .setPlaceholder('เช่น น้ำเหนือ, ปัน, นน')
            .setStyle(TextInputStyle.Short)
            .setRequired(true);
          completeModal.addComponents(new ActionRowBuilder().addComponents(nickInput));
        }

        if (missingPhone) {
          const phoneInput = new TextInputBuilder()
            .setCustomId('input_phone')
            .setLabel('เบอร์โทรศัพท์ (เช่น 0891234567)')
            .setPlaceholder('กรอกเบอร์โทรศัพท์มือถือ')
            .setStyle(TextInputStyle.Short)
            .setRequired(true);
          completeModal.addComponents(new ActionRowBuilder().addComponents(phoneInput));
        }

        if (missingClass) {
          const classInput = new TextInputBuilder()
            .setCustomId('input_class')
            .setLabel('ระดับชั้น (เช่น 6/7 ไม่ต้องใส่ ม.)')
            .setPlaceholder('เช่น 6/7, 5/2, 4/10')
            .setStyle(TextInputStyle.Short)
            .setRequired(true);
          completeModal.addComponents(new ActionRowBuilder().addComponents(classInput));
        }

        if (missingNo) {
          const noInput = new TextInputBuilder()
            .setCustomId('input_no')
            .setLabel('เลขที่ในห้องเรียน')
            .setPlaceholder('เช่น 15, 23')
            .setStyle(TextInputStyle.Short)
            .setRequired(true);
          completeModal.addComponents(new ActionRowBuilder().addComponents(noInput));
        }

        await interaction.showModal(completeModal);
        return;
      }

      // หากยังไม่ได้กำหนดวันเวร ให้ข้ามไปขั้นตอนเลือกวันเวรทันที
      if (!member.duty_day || member.duty_day === '-') {
        await showDutySelection(interaction, member.id, member.nickname, `${member.first_name} ${member.last_name}`);
        return;
      }

      const confirmEmbed = new EmbedBuilder()
        .setTitle('🛡️ [ขั้นตอนที่ 1/3] ตรวจสอบข้อมูลตัวตนของคุณ')
        .setColor('#3498DB')
        .setDescription(
          `โปรดตรวจสอบข้อมูลด้านล่างนี้ว่าถูกต้องและตรงกับตัวคุณหรือไม่\n\n` +
          `👤 **ชื่อ-นามสกุล:** ${member.first_name} ${member.last_name} (**${member.nickname}**)\n` +
          `🏫 **ชั้นเรียน:** มัธยมศึกษาปีที่ **${member.grade_class}** (เลขที่ **${member.student_no}**)\n` +
          `📅 **เวรประจำวัน:** **${getShiftLabel(member.duty_day) || member.duty_day}**\n` +
          `📞 **เบอร์โทรศัพท์:** \`${member.phone_number || '-'}\`\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `🔹 **สถานะขั้นตอน:** 🟩⬜⬜ (ขั้นตอนที่ 1 จาก 3)`
        );

      const confirmRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_confirm_identity_${member.id}`)
          .setLabel('✅ ข้อมูลถูกต้อง ยืนยันตัวตน')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId('btn_reg_choose_student')
          .setLabel('↩️ ไม่ใช่ / เลือกชื่อใหม่')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.update({
        embeds: [confirmEmbed],
        content: null,
        components: [confirmRow]
      });
    }

    if (interaction.isModalSubmit() && interaction.customId === 'modal_new_member') {
      await interaction.deferReply({ ephemeral: true });

      const rawFullName = interaction.fields.getTextInputValue('input_full_name').trim();
      const nickname = interaction.fields.getTextInputValue('input_nickname').trim();
      const rawClass = interaction.fields.getTextInputValue('input_class').trim();
      const studentNo = parseInt(interaction.fields.getTextInputValue('input_no').trim(), 10) || 0;
      const phone = interaction.fields.getTextInputValue('input_phone').trim();

      // 1. ตรวจสอบและจัดระเบียบคำนำหน้าชื่อจริง (ต้องขึ้นต้นด้วย นาย/นาง/นางสาว ติดกับชื่อจริงเลย)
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

      // 3. ตรวจสอบข้อมูลสมาชิกเดิม (ค้นหาตาม discord_id ก่อน ไม่ว่าจะสถานะใด เพื่อป้องกัน UNIQUE constraint collision)
      let existingMember = null;
      try {
        const { data: byDiscord } = await supabase
          .from('members')
          .select('id, status, duty_day, duty_id')
          .eq('discord_id', interaction.user.id)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (byDiscord?.id) existingMember = byDiscord;

        if (!existingMember) {
          const { data: byName } = await supabase
            .from('members')
            .select('id, status, duty_day, duty_id')
            .eq('first_name', firstName)
            .eq('last_name', lastName)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (byName?.id) existingMember = byName;
        }
      } catch (e) {
        console.warn('[CHECK EXISTING MEMBER NOTICE]:', e.message);
      }

      let newMember = null;
      if (existingMember?.id) {
        // หากผู้ใช้นี้มี discord_id ผูกกับแถวอื่น ให้ปลดล็อกแถวอื่นก่อนเพื่อความปลอดภัย
        await supabase
          .from('members')
          .update({ discord_id: null })
          .eq('discord_id', interaction.user.id)
          .neq('id', existingMember.id);

        const updatePayload = {
          first_name: firstName,
          last_name: lastName,
          nickname: nickname,
          grade_class: cleanedGradeClass,
          student_no: studentNo,
          phone_number: phone,
          discord_id: interaction.user.id,
          updated_at: new Date()
        };
        // ถ้าสถานะเดิมไม่ใช่ ACTIVE ให้ตั้งเป็น PENDING_APPROVAL
        if (existingMember.status !== 'ACTIVE') {
          updatePayload.status = 'PENDING_APPROVAL';
        }

        const { data: updatedMember, error: upErr } = await supabase
          .from('members')
          .update(updatePayload)
          .eq('id', existingMember.id)
          .select()
          .single();

        if (upErr) throw upErr;
        newMember = updatedMember;
      } else {
        // เคลียร์ discord_id ออกจากแถวอื่นที่อาจตกค้างก่อน insert
        await supabase
          .from('members')
          .update({ discord_id: null })
          .eq('discord_id', interaction.user.id);

        const { data: insertedMember, error: inErr } = await supabase
          .from('members')
          .insert({
            first_name: firstName,
            last_name: lastName,
            nickname: nickname,
            grade_class: cleanedGradeClass,
            student_no: studentNo,
            phone_number: phone,
            discord_id: interaction.user.id,
            role: 'MEMBER',
            shift_role: 'MEMBER',
            status: 'PENDING_APPROVAL'
          })
          .select()
          .single();

        if (inErr) throw inErr;
        newMember = insertedMember;
      }

      await showDutySelection(interaction, newMember.id, nickname, `${firstName} ${lastName}`);
    }

    if (interaction.isModalSubmit() && interaction.customId === 'modal_teacher_register') {
      await interaction.deferReply({ ephemeral: true });

      const rawFullName = interaction.fields.getTextInputValue('input_teacher_full_name').trim();
      const nickname = interaction.fields.getTextInputValue('input_teacher_nickname').trim();
      const rawDept = interaction.fields.getTextInputValue('input_teacher_dept').trim();
      const phone = interaction.fields.getTextInputValue('input_teacher_phone').trim();

      const cleanedFullName = cleanFullName(rawFullName);
      const nameParts = cleanedFullName.split(' ');
      const firstName = nameParts[0] || cleanedFullName;
      const lastName = nameParts.slice(1).join(' ') || '-';
      const dept = `กลุ่มสาระฯ ${rawDept.replace('กลุ่มสาระฯ', '').replace('กลุ่มสาระ', '').trim()}`;

      // ตรวจสอบสมาชิกเดิม
      let existingMember = null;
      try {
        const { data: byDiscord } = await supabase
          .from('members')
          .select('id, status, role')
          .eq('discord_id', interaction.user.id)
          .maybeSingle();
        if (byDiscord) existingMember = byDiscord;
      } catch (e) {}

      let teacherMember = null;
      if (existingMember?.id) {
        await supabase
          .from('members')
          .update({ discord_id: null })
          .eq('discord_id', interaction.user.id)
          .neq('id', existingMember.id);

        const { data: updated, error: upErr } = await supabase
          .from('members')
          .update({
            first_name: firstName,
            last_name: lastName,
            nickname: nickname,
            grade_class: dept,
            student_no: null,
            phone_number: phone,
            duty_day: 'ALL',
            duty_id: null,
            role: 'TEACHER',
            shift_role: 'TEACHER',
            discord_id: interaction.user.id,
            status: existingMember.status === 'ACTIVE' ? 'ACTIVE' : 'PENDING_APPROVAL',
            updated_at: new Date()
          })
          .eq('id', existingMember.id)
          .select()
          .single();
        if (upErr) throw upErr;
        teacherMember = updated;
      } else {
        await supabase
          .from('members')
          .update({ discord_id: null })
          .eq('discord_id', interaction.user.id);

        const { data: inserted, error: inErr } = await supabase
          .from('members')
          .insert({
            first_name: firstName,
            last_name: lastName,
            nickname: nickname,
            grade_class: dept,
            student_no: null,
            phone_number: phone,
            duty_day: 'ALL',
            duty_id: null,
            role: 'TEACHER',
            shift_role: 'TEACHER',
            discord_id: interaction.user.id,
            status: 'PENDING_APPROVAL'
          })
          .select()
          .single();
        if (inErr) throw inErr;
        teacherMember = inserted;
      }

      // ส่งข้อความแจ้งให้ครูแนบรูปถ่ายหน้าตรงในช่องนี้
      const teacherSuccessEmbed = new EmbedBuilder()
        .setTitle('✅ บันทึกข้อมูลครูที่ปรึกษาเรียบร้อยแล้ว')
        .setDescription(
          `สวัสดีครับ อาจารย์ **${firstName} ${lastName} (${nickname})**\n` +
          `• 🏫 **สังกัด:** ${dept}\n` +
          `• 📞 **เบอร์ติดต่อ:** ${phone}\n` +
          `• 🎖️ **ตำแหน่ง:** 👨‍🏫 ครูที่ปรึกษางานสารวัตรนักเรียน\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `📸 **ขั้นตอนสุดท้าย: แนบรูปถ่ายหน้าตรงเพื่อทำบัตรประจำตัว (3D Card)**\n` +
          `โปรดส่งรูปถ่ายหน้าตรงในเครื่องแบบของคุณครู เข้ามาในห้องนี้ได้ทันที\n` +
          `เมื่อส่งรูปแล้ว ระบบจะประมวลผลและส่งคำขออนุมัติไปยังคณะผู้บริหารโดยอัตโนมัติครับ\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━`
        )
        .setColor('#F1C40F')
        .setFooter({ text: 'ระบบลงทะเบียนครูที่ปรึกษา • โรงเรียนพระนารายณ์' });

      await interaction.editReply({ embeds: [teacherSuccessEmbed] });
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_complete_member_')) {
      const memberId = interaction.customId.replace('modal_complete_member_', '');
      const updates = {};

      try {
        const nickname = interaction.fields.getTextInputValue('input_nickname')?.trim();
        if (nickname) updates.nickname = nickname;
      } catch (e) {}

      try {
        const phone = interaction.fields.getTextInputValue('input_phone')?.trim();
        if (phone) updates.phone_number = phone;
      } catch (e) {}

      try {
        const gradeClass = interaction.fields.getTextInputValue('input_class')?.trim();
        if (gradeClass) updates.grade_class = gradeClass.replace(/^ม\./, '').trim();
      } catch (e) {}

      try {
        const rawNo = interaction.fields.getTextInputValue('input_no')?.trim();
        if (rawNo) updates.student_no = parseInt(rawNo, 10) || null;
      } catch (e) {}

      updates.updated_at = new Date();

      if (Object.keys(updates).length > 0) {
        await supabase.from('members').update(updates).eq('id', memberId);
      }

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

      if (!member.duty_day || member.duty_day === '-') {
        await showDutySelection(interaction, member.id, member.nickname, `${member.first_name} ${member.last_name}`);
      } else {
        const confirmEmbed = new EmbedBuilder()
          .setTitle('🛡️ [ขั้นตอนที่ 1/3] ตรวจสอบข้อมูลตัวตนของคุณ')
          .setColor('#3498DB')
          .setDescription(
            `โปรดตรวจสอบข้อมูลด้านล่างนี้ว่าถูกต้องและตรงกับตัวคุณหรือไม่\n\n` +
            `👤 **ชื่อ-นามสกุล:** ${member.first_name} ${member.last_name} (**${member.nickname}**)\n` +
            `🏫 **ชั้นเรียน:** มัธยมศึกษาปีที่ **${member.grade_class}** (เลขที่ **${member.student_no || '-'}**)\n` +
            `📅 **เวรประจำวัน:** **${getShiftLabel(member.duty_day) || member.duty_day}**\n` +
            `📞 **เบอร์โทรศัพท์:** \`${member.phone_number || '-'}\`\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `🔹 **สถานะขั้นตอน:** 🟩⬜⬜ (ขั้นตอนที่ 1 จาก 3)`
          );

        const confirmRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`btn_confirm_identity_${member.id}`)
            .setLabel('✅ ข้อมูลถูกต้อง ยืนยันตัวตน')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId('btn_reg_choose_student')
            .setLabel('↩️ ไม่ใช่ / เลือกชื่อใหม่')
            .setStyle(ButtonStyle.Secondary)
        );

        await interaction.reply({
          embeds: [confirmEmbed],
          components: [confirmRow],
          ephemeral: true
        });
      }
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_fill_phone_')) {
      const memberId = interaction.customId.replace('modal_fill_phone_', '');
      const phone = interaction.fields.getTextInputValue('input_phone').trim();

      await supabase.from('members').update({ phone_number: phone }).eq('id', memberId);
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      if (!member.duty_day || member.duty_day === '-') {
        await showDutySelection(interaction, member.id, member.nickname, `${member.first_name} ${member.last_name}`);
      } else {
        await showDutySelection(interaction, member.id, member.nickname, `${member.first_name} ${member.last_name}`);
      }
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('btn_confirm_identity_')) {
      const memberId = interaction.customId.replace('btn_confirm_identity_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

      if (!member.duty_day || member.duty_day === '-') {
        await showDutySelection(interaction, member.id, member.nickname, `${member.first_name} ${member.last_name}`);
      } else if (member.status === 'ACTIVE') {
        await linkPreActivatedMemberToDiscord(interaction, member, member.duty_day);
      } else {
        await interaction.deferUpdate();
        // เคลียร์ discord_id ออกจากแถวอื่นของผู้ใช้นี้ก่อน เพื่อป้องกัน duplicate
        await supabase
          .from('members')
          .update({ discord_id: null })
          .eq('discord_id', interaction.user.id)
          .neq('id', memberId);

        await supabase
          .from('members')
          .update({
            discord_id: interaction.user.id,
            status: 'PENDING_APPROVAL',
            updated_at: new Date()
          })
          .eq('id', memberId);

        if (ROLE_IDS.UNVERIFIED) {
          try {
            const gm = await interaction.guild.members.fetch(interaction.user.id);
            await gm.roles.add(ROLE_IDS.UNVERIFIED).catch(() => {});
          } catch (e) {}
        }

        const promptPhotoEmbed = new EmbedBuilder()
          .setTitle('📸 [ขั้นตอนสุดท้าย] กรุณาส่งรูปถ่ายหน้าตรงของคุณ')
          .setColor('#F39C12')
          .setDescription(
            `ระบบได้บันทึกข้อมูลส่วนตัวของ **${member.first_name} ${member.last_name} (${member.nickname})** เรียบร้อยแล้ว!\n\n` +
            `👉 **ส่งรูปในช่องนี้เพื่ออัพโหลดรูปหน้าคุณ**\n` +
            `*(แนบไฟล์รูปถ่ายหน้าตรงในเครื่องแบบของคุณ เพื่อนำไปจัดทำบัตรประจำตัวและส่งขออนุมัติ)*\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `💡 *เมื่อคุณส่งรูปเข้ามาในช่องนี้แล้ว บอทจะบันทึกรูปและให้คุณตรวจสอบเพื่อกดยืนยันก่อนเสนอผู้บริหารทันที*`
          )
          .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์' });

        await interaction.editReply({
          embeds: [promptPhotoEmbed],
          components: []
        });
      }
      return;
    }
    // 2. เลือกเวรประจำสัปดาห์ (จันทร์ - ศุกร์) -> ขั้นถัดไปถามเรื่องเวรพิเศษ
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('select_duty_day_')) {
      await interaction.deferUpdate();
      const memberId = interaction.customId.replace('select_duty_day_', '');
      const selectedWeekday = interaction.values[0];

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      const weekdayName = DAY_NAMES[selectedWeekday] || selectedWeekday;
      const specialCodePreview = selectedWeekday === 'Th' ? 'ThS' : `${selectedWeekday}S`;

      // สร้างปุ่มถามว่า เป็นเวรพิเศษ (ปฏิบัติหน้าที่ทุกวัน) ด้วยหรือไม่?
      const specialEmbed = new EmbedBuilder()
        .setTitle('⭐ [ขั้นตอนที่ 2/3] เลือกลักษณะการปฏิบัติหน้าที่')
        .setColor('#9B59B6')
        .setDescription(
          `คุณได้เลือกวันเวรหลักเรียบร้อยแล้ว โปรดระบุว่าคุณเป็น **เวรพิเศษ** หรือไม่\n\n` +
          `👤 **สารวัตร:** ${member?.first_name || ''} ${member?.last_name || ''} (**${member?.nickname || ''}**)\n` +
          `📅 **เวรประจำวันหลัก:** **เวรวัน${weekdayName}** (\`${selectedWeekday}\`)\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `📌 **คำอธิบายความแตกต่าง:**\n` +
          `• **เวรพิเศษ (มาทุกวัน):** ได้รับรหัส \`[${specialCodePreview}]\` ปฏิบัติหน้าที่อำนวยความสะดวกทุกวัน\n` +
          `• **เวรเฉพาะวัน:** ปฏิบัติหน้าที่เฉพาะวัน${weekdayName} เท่านั้น ได้รับรหัส \`[${selectedWeekday}]\`\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `🔹 **สถานะขั้นตอน:** 🟩🟩⬜ (ขั้นตอนที่ 2 จาก 3)`
        );

      const specialRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_special_shift_yes_${memberId}_${selectedWeekday}`)
          .setLabel('⭐ ใช่ เป็นเวรพิเศษ (มาทุกวัน)')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`btn_special_shift_no_${memberId}_${selectedWeekday}`)
          .setLabel('👤 ปฏิบัติหน้าที่เฉพาะวันเท่านั้น')
          .setStyle(ButtonStyle.Secondary)
      );

      const backRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_back_to_duty_${memberId}`)
          .setLabel('↩️ ย้อนกลับไปเลือกวันเวรใหม่')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.editReply({
        embeds: [specialEmbed],
        content: null,
        components: [specialRow, backRow]
      });
      return;
    }

    // ปุ่มย้อนกลับไปเลือกวันเวรประจำสัปดาห์ใหม่
    if (interaction.isButton() && interaction.customId.startsWith('btn_back_to_duty_')) {
      await interaction.deferUpdate();
      const memberId = interaction.customId.replace('btn_back_to_duty_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();
      if (member) {
        await showDutySelection(interaction, member.id, member.nickname, `${member.first_name} ${member.last_name}`);
      }
      return;
    }

    // จัดการการเลือกเวรพิเศษ (ใช่ / ไม่ใช่) แล้วส่งให้ผู้บริหารอนุมัติ
    if (interaction.isButton() && (interaction.customId.startsWith('btn_special_shift_yes_') || interaction.customId.startsWith('btn_special_shift_no_'))) {
      await interaction.deferUpdate();
      const isSpecial = interaction.customId.startsWith('btn_special_shift_yes_');
      const prefix = isSpecial ? 'btn_special_shift_yes_' : 'btn_special_shift_no_';
      const parts = interaction.customId.replace(prefix, '').split('_');
      const memberId = parts[0];
      const weekday = parts[1] || 'M';

      // ถ้าเป็นเวรพิเศษ รหัสผลัดจะเป็น: M -> MS, T -> TS, W -> WS, Th -> ThS, F -> FS
      const effectiveDutyDay = isSpecial ? (weekday === 'Th' ? 'ThS' : `${weekday}S`) : weekday;

      const { data: currentMember } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (currentMember && currentMember.status === 'ACTIVE') {
        await linkPreActivatedMemberToDiscord(interaction, currentMember, effectiveDutyDay);
        return;
      }

      // เคลียร์ discord_id ออกจากแถวอื่นของผู้ใช้นี้ก่อน เพื่อป้องกัน UNIQUE constraint collision
      await supabase
        .from('members')
        .update({ discord_id: null })
        .eq('discord_id', interaction.user.id)
        .neq('id', memberId);

      const { error: updateErr } = await supabase
        .from('members')
        .update({
          discord_id: interaction.user.id,
          duty_day: effectiveDutyDay,
          status: 'PENDING_APPROVAL',
          updated_at: new Date()
        })
        .eq('id', memberId);

      if (updateErr) {
        console.error('Failed to update member duty_day/discord_id in special selection:', updateErr);
      }

      if (ROLE_IDS.UNVERIFIED) {
        try {
          const gm = await interaction.guild.members.fetch(interaction.user.id);
          await gm.roles.add(ROLE_IDS.UNVERIFIED).catch(() => {});
        } catch (e) {}
      }

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

      const shiftLabel = getShiftLabel(effectiveDutyDay);

      const promptPhotoEmbed = new EmbedBuilder()
        .setTitle('📸 [ขั้นตอนสุดท้าย] กรุณาส่งรูปถ่ายหน้าตรงของคุณ')
        .setColor('#F39C12')
        .setDescription(
          `ระบบได้บันทึกข้อมูลส่วนตัวของ **${member.first_name} ${member.last_name} (${member.nickname})** เรียบร้อยแล้ว!\n\n` +
          `👉 **ส่งรูปในช่องนี้เพื่ออัพโหลดรูปหน้าคุณ**\n` +
          `*(แนบไฟล์รูปถ่ายหน้าตรงในเครื่องแบบของคุณ เพื่อนำไปจัดทำบัตรประจำตัวและส่งขออนุมัติ)*\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `💡 *เมื่อคุณส่งรูปเข้ามาในช่องนี้แล้ว บอทจะบันทึกรูปและให้คุณตรวจสอบเพื่อกดยืนยันก่อนเสนอผู้บริหารทันที*`
        )
        .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์' });

      await interaction.editReply({
        embeds: [promptPhotoEmbed],
        content: null,
        components: []
      });
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_check_my_registration_status') {
      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!member) {
        await interaction.reply({
          content: '⚠️ ไม่พบข้อมูลการลงทะเบียนของคุณในระบบ กรุณากดปุ่ม **"🛡️ เริ่มต้นลงทะเบียนสารวัตร"** ด้านบนเพื่อเริ่มต้นลงทะเบียนครับ',
          ephemeral: true
        });
        return;
      }

      if (member.status === 'ACTIVE') {
        const activeEmbed = new EmbedBuilder()
          .setTitle('✅ คุณเป็นสารวัตรนักเรียนที่ได้รับการอนุมัติแล้ว')
          .setDescription(
            `สวัสดีครับคุณ **${member.first_name} ${member.last_name} (${member.nickname || '-'})**\n` +
            `รหัสเวร: \`[${member.duty_id || 'สารวัตร'}]\` | ผลัด: \`${member.duty_day || '-'}\`\n\n` +
            `บัตรประจำตัวสารวัตรดิจิทัล 3D ของคุณพร้อมใช้งานแล้ว สามารถกดดูได้ที่ปุ่มด้านล่างครับ`
          )
          .setColor('#2ECC71')
          .setFooter({ text: 'ระบบบริการสารวัตร • โรงเรียนพระนารายณ์ (ข้อความนี้เห็นเฉพาะคุณ)' });

        const activeRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel('🪪 เปิดดูบัตรประจำตัว 3D')
            .setStyle(ButtonStyle.Link)
            .setURL(`${getWebDashboardUrl()}/card?id=${member.id}`)
        );

        await interaction.reply({ embeds: [activeEmbed], components: [activeRow], ephemeral: true });
        return;
      }

      if (member.status === 'PENDING_APPROVAL') {
        const pendingEmbed = new EmbedBuilder()
          .setTitle('⏳ ข้อมูลของคุณอยู่ระหว่างรอคณะผู้บริหารตรวจสอบและอนุมัติ')
          .setDescription(
            `สวัสดีครับคุณ **${member.first_name} ${member.last_name} (${member.nickname || '-'})**\n` +
            `คำขอลงทะเบียนและรูปถ่ายของคุณได้ถูกส่งไปยังห้องประชุมของคณะผู้บริหารแล้ว\n\n` +
            `เมื่อได้รับการอนุมัติเรียบร้อย บอทจะแจ้งเตือนและจัดทำ **บัตรประจำตัวสารวัตร 3D** ให้คุณทันทีครับ!`
          )
          .setImage(member.profile_image_url)
          .setColor('#F59E0B')
          .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์ (ข้อความนี้เห็นเฉพาะคุณ)' });

        await interaction.reply({ embeds: [pendingEmbed], ephemeral: true });
        return;
      }

      // หากมีรูปหรือยังไม่ได้ยืนยัน ให้เปิดการ์ดตรวจสอบข้อมูลส่วนตัว
      const { embed, row } = buildPrivateReviewCard(member);
      await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
      return;
    }

    // 🛡️ ปุ่มเปิดดูข้อมูลส่วนตัวและรูปถ่ายขนาด 1 นิ้ว (เฉพาะบุคคล - Ephemeral)
    if (interaction.isButton() && (interaction.customId.startsWith('btn_view_private_profile_') || interaction.customId.startsWith('btn_view_photo_'))) {
      const isProfile = interaction.customId.startsWith('btn_view_private_profile_');
      const memberId = interaction.customId.replace(isProfile ? 'btn_view_private_profile_' : 'btn_view_photo_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!member || member.discord_id !== interaction.user.id) {
        await interaction.reply({ content: '⛔ เมนูนี้สามารถดูได้เฉพาะเจ้าของข้อมูลเท่านั้นครับ', ephemeral: true });
        return;
      }

      const { embed, row } = buildPrivateReviewCard(member);

      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ embeds: [embed], components: [row] });
      } else {
        await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
      }
      return;
    }

    // ✏️ ปุ่มเมนูเลือกรายการแก้ไขข้อมูลผู้สมัคร (ตัวอักษร หรือ รูปภาพ)
    if (interaction.isButton() && interaction.customId.startsWith('btn_edit_registration_info_')) {
      const memberId = interaction.customId.replace('btn_edit_registration_info_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!member || member.discord_id !== interaction.user.id) {
        await interaction.reply({ content: '⛔ เมนูนี้เฉพาะเจ้าของข้อมูลเท่านั้นครับ', ephemeral: true });
        return;
      }

      const editMenuEmbed = new EmbedBuilder()
        .setTitle('✏️ เลือกรายการที่ต้องการแก้ไข')
        .setDescription(
          `คุณ **${member.first_name} ${member.last_name} (${member.nickname || '-'})** สามารถเลือกแก้ไขได้ดังนี้:\n\n` +
          `1️⃣ **[✏️ แก้ไขข้อมูลตัวอักษร]** — แก้ไขชื่อ-สกุล, ชื่อเล่น, ชั้น/ห้อง, เลขที่, หรือเบอร์โทรศัพท์\n` +
          `2️⃣ **[🔄 เปลี่ยนรูปถ่ายใหม่]** — ยกเลิกรูปถ่ายปัจจุบัน และส่งรูปถ่ายหน้าตรงรูปใหม่`
        )
        .setColor('#F39C12')
        .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์ (ข้อความนี้เห็นเฉพาะคุณ)' });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_edit_reg_text_${member.id}`)
          .setLabel('✏️ แก้ไขข้อมูลตัวอักษร')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`btn_reupload_photo_${member.id}`)
          .setLabel('🔄 เปลี่ยนรูปถ่ายใหม่')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId(`btn_view_private_profile_${member.id}`)
          .setLabel('⬅️ ย้อนกลับ')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.update({
        embeds: [editMenuEmbed],
        components: [row]
      });
      return;
    }

    // ✏️ ปุ่มเปิด Modal แก้ไขข้อมูลตัวอักษร
    if (interaction.isButton() && interaction.customId.startsWith('btn_edit_reg_text_')) {
      const memberId = interaction.customId.replace('btn_edit_reg_text_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!member || member.discord_id !== interaction.user.id) {
        await interaction.reply({ content: '⛔ เมนูนี้เฉพาะเจ้าของข้อมูลเท่านั้นครับ', ephemeral: true });
        return;
      }

      const modal = buildRegistrationEditModal(member);
      await interaction.showModal(modal);
      return;
    }

    // 📝 จัดการการส่ง Modal แก้ไขข้อมูลผู้สมัคร
    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_edit_reg_')) {
      await interaction.deferUpdate();
      const memberId = interaction.customId.replace('modal_edit_reg_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!member || member.discord_id !== interaction.user.id) {
        return;
      }

      const rawFullName = interaction.fields.getTextInputValue('input_name').trim();
      const nickname = interaction.fields.getTextInputValue('input_nickname').trim();
      const rawClass = interaction.fields.getTextInputValue('input_grade').trim();
      const studentNo = parseInt(interaction.fields.getTextInputValue('input_student_no').trim(), 10) || member.student_no;
      const phone = interaction.fields.getTextInputValue('input_phone').trim();

      const cleanedFullName = cleanFullName(rawFullName);
      const cleanedGradeClass = cleanGradeClass(rawClass) || member.grade_class;
      const nameParts = cleanedFullName.split(' ');
      const firstName = nameParts[0] || cleanedFullName;
      const lastName = nameParts.slice(1).join(' ') || member.last_name;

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
        .eq('id', member.id);

      const { data: updatedMember } = await supabase.from('members').select('*').eq('id', member.id).single();
      const { embed, row } = buildPrivateReviewCard(updatedMember);

      await interaction.editReply({
        content: `✅ บันทึกการแก้ไขข้อมูลเรียบร้อยแล้ว! โปรดตรวจสอบข้อมูลและกดยืนยันด้านล่าง:`,
        embeds: [embed],
        components: [row]
      });
      return;
    }

    // 🔄 รีเฟรชรูปภาพเพื่อดึงรูปที่เพิ่งครอปบนเว็บมาแสดงทันที
    if (interaction.isButton() && interaction.customId.startsWith('btn_refresh_photo_')) {
      const memberId = interaction.customId.replace('btn_refresh_photo_', '');
      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!member || member.discord_id !== interaction.user.id) {
        await interaction.reply({ content: '⛔ เมนูนี้เฉพาะเจ้าของรูปภาพเท่านั้นครับ', ephemeral: true });
        return;
      }

      const pending = pendingPhotoConfirmations.get(memberId);
      const photoUrl = (member.photo_cropped_at && member.profile_image_url)
        ? member.profile_image_url
        : (pending?.photoUrl || member.profile_image_url);

      if (!photoUrl) {
        await interaction.reply({ content: '⚠️ ไม่พบข้อมูลรูปถ่าย กรุณาส่งรูปใหม่อีกครั้งในช่องนี้ครับ', ephemeral: true });
        return;
      }

      let cropUrl = pending?.cropUrl;
      if (!cropUrl) {
        const cropToken = crypto.randomBytes(32).toString('hex');
        try {
          await supabase.from('crop_tokens').insert({
            token: cropToken,
            member_id: member.id,
            discord_id: interaction.user.id,
            source_image_url: photoUrl,
            expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString()
          });
          cropUrl = `${getWebDashboardUrl()}/crop?token=${cropToken}`;
        } catch (e) {
          cropUrl = `${getWebDashboardUrl()}/crop`;
        }
      }

      const { embed, row } = buildPreApprovalEmbed(member, photoUrl, cropUrl);

      await interaction.update({
        embeds: [embed],
        components: [row]
      });
      return;
    }

    // 📸 จัดการปุ่มยืนยันหรือเปลี่ยนรูปถ่ายหน้าตรงสารวัตร (ก่อนส่งขออนุมัติ)
    if (interaction.isButton() && (interaction.customId.startsWith('btn_confirm_photo_') || interaction.customId.startsWith('btn_confirm_send_approval_') || interaction.customId.startsWith('btn_reupload_photo_'))) {
      const isConfirm = interaction.customId.startsWith('btn_confirm_photo_') || interaction.customId.startsWith('btn_confirm_send_approval_');
      const memberId = interaction.customId
        .replace('btn_confirm_send_approval_', '')
        .replace('btn_confirm_photo_', '')
        .replace('btn_reupload_photo_', '');

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();
      if (!member || member.discord_id !== interaction.user.id) {
        await interaction.reply({ content: '⛔ ปุ่มนี้สำหรับเจ้าของข้อมูลเท่านั้นครับ', ephemeral: true });
        return;
      }

      const pending = pendingPhotoConfirmations.get(memberId);

      if (!isConfirm) {
        // กดยกเลิก / ขอเปลี่ยนรูปภาพใหม่ -> นำผู้ใช้กลับสู่กระบวนการส่งรูปใหม่อีกครั้ง
        const isServiceUpdate = pending?.isServiceUpdate;
        pendingPhotoConfirmations.delete(memberId);
        if (isServiceUpdate && member.discord_id) {
          activeServicePhotoSessions.set(member.discord_id, {
            member,
            timestamp: Date.now()
          });
        }
        await interaction.update({
          content: `🔄 <@${interaction.user.id}> คุณได้ยกเลิกรูปถ่ายเดิมเรียบร้อยแล้ว **กรุณาแนบและส่งรูปถ่ายหน้าตรงรูปใหม่ในช่องนี้ได้เลยครับ**`,
          embeds: [],
          components: []
        }).catch(async () => {
          await interaction.reply({
            content: `🔄 <@${interaction.user.id}> คุณได้ยกเลิกรูปถ่ายเดิมเรียบร้อยแล้ว **กรุณาแนบและส่งรูปถ่ายหน้าตรงรูปใหม่ในช่องนี้ได้เลยครับ**`,
            ephemeral: false
          }).catch(() => {});
        });
        return;
      }

      // อัปเดตหรือลบข้อความ Prompt ในช่องสาธารณะเพื่อให้ห้องสะอาด (กรณีไม่ได้กดจากข้อความ Prompt นั้นโดยตรง)
      if (pending?.promptMsgId && pending?.channelId && (!interaction.message || interaction.message.id !== pending.promptMsgId)) {
        try {
          const ch = await client.channels.fetch(pending.channelId).catch(() => null);
          if (ch) {
            const pMsg = await ch.messages.fetch(pending.promptMsgId).catch(() => null);
            if (pMsg) {
              await pMsg.edit({
                content: `⏳ <@${member.discord_id}> ได้ยืนยันข้อมูลและส่งคำขออนุมัติไปยังคณะผู้บริหารแล้ว`,
                embeds: [{
                  title: '⏳ ส่งคำขออนุมัติเรียบร้อยแล้ว [รอการตรวจสอบ]',
                  description: `คำขอลงทะเบียนของ <@${member.discord_id}> ได้ถูกส่งไปยังคณะผู้บริหารเรียบร้อยแล้ว กรุณารอการพิจารณาอนุมัติครับ`,
                  color: 0xF59E0B,
                  footer: { text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์' },
                  timestamp: new Date().toISOString()
                }],
                components: []
              }).catch(() => {});
            }
          }
        } catch (e) {}
      }

      // กดยืนยันใช้รูปนี้ -> บันทึกลง Supabase และส่งขออนุมัติเข้าห้องประชุมหัวหน้าทันที
      await interaction.deferUpdate();
      // หากผู้ใช้ไปครอปรูปบนเว็บมาแล้ว ให้ใช้รูปที่ครอปแล้ว (จากฐานข้อมูล) เป็นอันดับแรก
      const photoUrl = (member.photo_cropped_at && member.profile_image_url)
        ? member.profile_image_url
        : (pending?.photoUrl || member.profile_image_url);
      pendingPhotoConfirmations.delete(memberId);

      // บันทึกตำแหน่งข้อความยืนยันในห้องแชท เพื่อตามไปลบอัตโนมัติเมื่ออนุมัติ/ปฏิเสธ
      const promptChanId = interaction.channelId;
      const promptMsgId = interaction.message?.id || pending?.promptMsgId;
      if (promptChanId && promptMsgId) {
        pendingPromptMessages.set(member.id, { channelId: promptChanId, messageId: promptMsgId, timestamp: Date.now() });
        try {
          await supabase.from('crop_tokens').upsert({
            token: `prompt_msg_${member.id}`,
            member_id: member.id,
            discord_id: interaction.user.id,
            source_image_url: `discord_prompt:${promptChanId}:${promptMsgId}`,
            expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
          }, { onConflict: 'token' });
        } catch (tokenErr) {
          console.warn('[PROMPT MSG TRACK NOTICE]:', tokenErr.message);
        }
      }

      await supabase.from('members').update({
        profile_image_url: photoUrl,
        status: 'PENDING_APPROVAL',
        updated_at: new Date()
      }).eq('id', member.id);

      // สำรองรูปภาพเข้า Google Drive เบื้องหลัง (หากยังไม่ได้อัปโหลดผ่านหน้าเว็บครอป)
      if (!member.gdrive_file_id && (pending?.filename || photoUrl)) {
        (async () => {
          try {
            const imgFetch = await fetch(photoUrl);
            if (imgFetch.ok) {
              const buf = Buffer.from(await imgFetch.arrayBuffer());
              const gName = pending?.filename || `member_${(member.duty_id || 'SW').replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.jpg`;
              const gRes = await uploadToGoogleDrive(buf, gName, {
                memberName: `${member.first_name || ''} ${member.last_name || ''}`.trim(),
                dutyId: member.duty_id || '-'
              });
              if (gRes && gRes.success) {
                await supabase.from('members').update({
                  gdrive_file_id: gRes.fileId,
                  gdrive_file_url: gRes.webViewLink
                }).eq('id', member.id);
              }
            }
          } catch (gErr) {
            console.warn('[GDRIVE BACKGROUND BACKUP NOTICE]:', gErr.message);
          }
        })();
      }

      const shiftLabel = getShiftLabel(member.duty_day);
      const isSpecial = member.duty_day && member.duty_day.endsWith('S');
      const weekday = member.duty_day ? baseDutyDay(member.duty_day) : 'M';
      const weekdayName = DAY_NAMES[weekday] || weekday;

      const doneEmbed = new EmbedBuilder()
        .setTitle('✅ ยืนยันข้อมูลและส่งคำขออนุมัติเรียบร้อยแล้ว')
        .setDescription(
          `ระบบได้บันทึกข้อมูลและส่งคำขอลงทะเบียนของคุณไปยังห้องประชุมของคณะผู้บริหารแล้ว!\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━`
        )
        .addFields(
          { name: '👤 สารวัตร', value: `\`${member.first_name} ${member.last_name}\` (\`${member.nickname}\`)`, inline: true },
          { name: '🏫 ชั้น / เลขที่', value: `ม.\`${member.grade_class}\` เลขที่ \`#${member.student_no}\``, inline: true },
          { name: '📞 เบอร์โทรศัพท์', value: `\`${member.phone_number || '-'}\``, inline: true },
          { name: '📅 วันปฏิบัติหน้าที่', value: `วัน${weekdayName} (\`${weekday}\`)`, inline: true },
          { name: '🏷️ ผลัดเวรสุทธิ', value: `**${shiftLabel}** ${isSpecial ? '⭐' : ''}`, inline: true },
          { name: '⏳ สถานะ', value: '⏳ **รอการอนุมัติ (PENDING APPROVAL)**', inline: true }
        )
        .setImage(photoUrl)
        .setColor('#2ECC71')
        .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์ (ข้อความนี้เห็นเฉพาะคุณ)' })
        .setTimestamp();

      await interaction.editReply({
        content: `✅ <@${interaction.user.id}> ดำเนินการส่งคำขออนุมัติเรียบร้อยแล้ว`,
        embeds: [doneEmbed],
        components: []
      });

      // ส่งการ์ดขออนุมัติเข้าห้องประชุมหัวหน้า พร้อมรูปถ่ายขนาดใหญ่
      let approvalChannel = null;
      const targetApprovalId = APPROVAL_CHANNEL_ID || '1567570916932722778';
      approvalChannel = await client.channels.fetch(targetApprovalId).catch(() => null);

      if (!approvalChannel && interaction.guild) {
        approvalChannel = interaction.guild.channels.cache.find(c =>
          c.isTextBased() && (c.name.includes('อนุมัติ') || c.name.includes('ห้องประชุมหัวหน้า') || c.name.includes('ผู้นำ-all-in-one'))
        ) || null;
      }

      if (approvalChannel) {
        const isTeacher = member.role === 'TEACHER' || member.shift_role === 'TEACHER';
        const isSpecial = member.duty_day && member.duty_day.endsWith('S');
        const weekday = member.duty_day ? baseDutyDay(member.duty_day) : 'M';
        const weekdayName = DAY_NAMES[weekday] || weekday;

        const metaTag = (promptChanId && promptMsgId) ? ` • [msg:${promptChanId}:${promptMsgId}]` : '';

        const approvalEmbed = isTeacher
          ? new EmbedBuilder()
              .setTitle('👨‍🏫 คำขอลงทะเบียนครูที่ปรึกษา [รอการตรวจสอบ]')
              .setDescription(
                `มีคุณครูทำรายการลงทะเบียนครูที่ปรึกษาฝ่ายสารวัตรเข้ามาใหม่ โปรดตรวจสอบและดำเนินการอนุมัติ\n\n` +
                `👤 **ชื่อ-สกุล:** ${member.first_name} ${member.last_name} (**ครู${member.nickname}**)\n` +
                `🏢 **กลุ่มสาระฯ / ฝ่าย:** ${member.grade_class || 'ครูที่ปรึกษา'}\n` +
                `📞 **เบอร์โทรศัพท์:** \`${member.phone_number || '-'}\`\n` +
                `🎖️ **บทบาท:** 👨‍🏫 ครูที่ปรึกษาฝ่ายสารวัตร (Teacher Advisor)\n` +
                `💬 **บัญชี Discord:** <@${interaction.user.id}> (\`${interaction.user.tag}\`)`
              )
              .setImage(photoUrl)
              .setColor('#F1C40F')
              .setFooter({ text: `ระบบลงทะเบียนครูที่ปรึกษา • โรงเรียนพระนารายณ์${metaTag}` })
              .setTimestamp()
          : new EmbedBuilder()
              .setTitle('📋 คำขอลงทะเบียนสารวัตรใหม่ [รอการตรวจสอบ]')
              .setDescription(
                `มีสารวัตรนักเรียนทำรายการลงทะเบียนและส่งรูปถ่ายเข้ามาใหม่ โปรดตรวจสอบและดำเนินการ\n\n` +
                `👤 **ชื่อ-สกุล:** ${member.first_name} ${member.last_name} (**${member.nickname}**)\n` +
                `🏫 **ชั้นเรียน:** ม.${member.grade_class} (เลขที่ ${member.student_no})\n` +
                `📞 **เบอร์โทรศัพท์:** \`${member.phone_number || '-'}\`\n` +
                `📅 **เวรประจำวัน:** วัน${weekdayName} (\`${weekday}\`)\n` +
                `⭐ **ลักษณะเวร:** ${isSpecial ? `⭐ **เวรพิเศษ (ทุกวัน)** [ผลัด \`${member.duty_day}\`]` : `👤 เวรเฉพาะวัน [ผลัด \`${member.duty_day}\`]`}\n` +
                `🏷️ **ผลัดเวรสุทธิ:** **${shiftLabel}**\n` +
                `💬 **บัญชี Discord:** <@${interaction.user.id}> (\`${interaction.user.tag}\`)`
              )
              .setImage(photoUrl)
              .setColor(isSpecial ? '#9B59B6' : '#F39C12')
              .setFooter({ text: `ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์${metaTag}` })
              .setTimestamp();

        const actionRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`btn_approve_member_${member.id}`)
            .setLabel('✅ อนุมัติการลงทะเบียน')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`btn_reject_member_${member.id}`)
            .setLabel('❌ ปฏิเสธคำขอ')
            .setStyle(ButtonStyle.Danger)
        );

        await approvalChannel.send({ embeds: [approvalEmbed], components: [actionRow] }).catch(err => {
          console.error('[APPROVAL SEND ERROR]:', err);
        });
      }
      return;
    }

    // 3. จัดการการอนุมัติโดยผู้บริหาร + แจกยศหัวหน้า/รองหัวหน้าเวรเฉพาะวัน
    if (interaction.isButton() && (interaction.customId.startsWith('btn_approve_member_') || interaction.customId.startsWith('btn_reject_member_'))) {
      const isLeader = interaction.member.permissions.has(PermissionsBitField.Flags.Administrator) ||
                       (ROLE_IDS.ADMIN && interaction.member.roles.cache.has(ROLE_IDS.ADMIN)) ||
                       (ROLE_IDS.TEACHER && interaction.member.roles.cache.has(ROLE_IDS.TEACHER)) ||
                       interaction.member.roles.cache.has(ROLE_IDS.PRESIDENT) ||
                       interaction.member.roles.cache.has(ROLE_IDS.VICE_PRESIDENT);

      if (!isLeader) {
        await interaction.reply({ content: '⛔ คุณไม่มีสิทธิ์ในการอนุมัติสมาชิก (สงวนสิทธิ์เฉพาะคณะผู้บริหารและหัวหน้างาน)', ephemeral: true });
        return;
      }

      await interaction.deferUpdate();

      if (interaction.customId.startsWith('btn_approve_member_')) {
        const memberId = interaction.customId.replace('btn_approve_member_', '');
        const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

        if (!member) {
          await interaction.editReply({ content: '❌ ไม่พบข้อมูลสมาชิกในระบบ', components: [] });
          return;
        }

        // 🧹 ลบข้อความการ์ดยืนยันในห้องลงทะเบียนทันทีเมื่อได้รับอนุมัติ
        await deleteRegistrationPromptMessage(memberId, interaction, member);

        // กู้คืนรอบเวรและ discord_id จากการ์ด embed อัตโนมัติ (ป้องกันกรณีหลุดเป็น null)
        let dutyDay = member.duty_day;
        if (!dutyDay && interaction.message?.embeds?.[0]?.description) {
          const desc = interaction.message.embeds[0].description;
          const match = desc.match(/(?:เวร|ผลัดเวรสุทธิ):\s*(.+)/);
          if (match) {
            const shiftText = match[1];
            if (shiftText.includes('(MS)') || (shiftText.includes('จันทร์') && shiftText.includes('พิเศษ'))) dutyDay = 'MS';
            else if (shiftText.includes('(TS)') || (shiftText.includes('อังคาร') && shiftText.includes('พิเศษ'))) dutyDay = 'TS';
            else if (shiftText.includes('(WS)') || (shiftText.includes('พุธ') && shiftText.includes('พิเศษ'))) dutyDay = 'WS';
            else if (shiftText.includes('(ThS)') || shiftText.includes('(TSS)') || shiftText.includes('(TsS)') || (shiftText.includes('พฤหัส') && shiftText.includes('พิเศษ'))) dutyDay = 'ThS';
            else if (shiftText.includes('(FS)') || (shiftText.includes('ศุกร์') && shiftText.includes('พิเศษ'))) dutyDay = 'FS';
            else if (shiftText.includes('(M)') || shiftText.includes('จันทร์')) dutyDay = 'M';
            else if (shiftText.includes('(T)') || shiftText.includes('อังคาร')) dutyDay = 'T';
            else if (shiftText.includes('(W)') || shiftText.includes('พุธ')) dutyDay = 'W';
            else if (shiftText.includes('(Th)') || shiftText.includes('พฤหัส')) dutyDay = 'Th';
            else if (shiftText.includes('(F)') || shiftText.includes('ศุกร์')) dutyDay = 'F';
            else if (shiftText.includes('(S)') || shiftText.includes('พิเศษ')) dutyDay = 'S';
          }
        }

        let discordId = member.discord_id;
        if (!discordId && interaction.message?.embeds?.[0]?.description) {
          const desc = interaction.message.embeds[0].description;
          const dMatch = desc.match(/<@(\d+)>/);
          if (dMatch) {
            discordId = dMatch[1];
            await supabase.from('members').update({ discord_id: null }).eq('discord_id', discordId).neq('id', memberId);
          }
        }

        const isTeacher = member.role === 'TEACHER';
        const effectiveDutyDay = isTeacher ? 'ALL' : (dutyDay || 'M');
        const dutyId = isTeacher ? null : (member.duty_id || await getNextAvailableDutyId(supabase, effectiveDutyDay));

        await supabase
          .from('members')
          .update({
            status: 'ACTIVE',
            duty_day: effectiveDutyDay,
            duty_id: dutyId,
            discord_id: discordId || member.discord_id,
            approved_by: interaction.user.id,
            approved_at: new Date(),
            updated_at: new Date()
          })
          .eq('id', memberId);

        member.duty_day = effectiveDutyDay;
        member.duty_id = dutyId;
        member.discord_id = discordId || member.discord_id;

        let roleErrorNote = '';
        if (member.discord_id) {
          try {
            const guildMember = await interaction.guild.members.fetch(member.discord_id).catch(() => null);
            if (guildMember && typeof guildMember.roles?.add === 'function') {
              if (typeof guildMember.setNickname === 'function') {
                const newNickname = isTeacher
                  ? `[ครูที่ปรึกษา] ${member.nickname} (${member.first_name})`
                  : `[${dutyId}] ${member.nickname} (${member.first_name})`;
                await guildMember.setNickname(newNickname.slice(0, 32)).catch((err) => {
                  console.warn('Cannot set nickname (likely Server Owner):', err.message);
                });
              }

              const rolesToAdd = isTeacher
                ? [ROLE_IDS.VERIFIED, ROLE_IDS.TEACHER].filter(Boolean)
                : [ROLE_IDS.VERIFIED, ...getDutyRoles(member.duty_day)];
              if (member.role === 'ADMIN' && ROLE_IDS.ADMIN) rolesToAdd.push(ROLE_IDS.ADMIN);
              if (member.role === 'TEACHER' && ROLE_IDS.TEACHER) rolesToAdd.push(ROLE_IDS.TEACHER);
              if (member.role === 'PRESIDENT' && ROLE_IDS.PRESIDENT) rolesToAdd.push(ROLE_IDS.PRESIDENT);
              if (member.role === 'VICE_PRESIDENT' && ROLE_IDS.VICE_PRESIDENT) rolesToAdd.push(ROLE_IDS.VICE_PRESIDENT);
              
              rolesToAdd.push(...await getLeadershipRoleIdsForMember(member.id));

              const validApprovedRoles = rolesToAdd.filter(rid => rid && interaction.guild.roles.cache.has(rid));
              if (validApprovedRoles.length > 0) {
                await guildMember.roles.add(validApprovedRoles).catch((err) => {
                  console.error('[ROLE ADD ERROR]:', err);
                  if (err.message && err.message.includes('Missing Permissions')) {
                    roleErrorNote = '\n⚠️ **เตือน:** บอทไม่มีสิทธิ์แจกยศเนื่องจาก **ลำดับยศ SARAWAT-BOT ต่ำกว่ายศอื่น** (กรุณาลากยศบอทขึ้นบนสุดใน Server Settings > Roles แล้วพิมพ์ `!sync-roles`)';
                  } else {
                    roleErrorNote = `\n⚠️ **เตือนเรื่องยศ:** ${err.message}`;
                  }
                });
              }

              // ถอดถอนยศเวรเก่าที่ตกค้างออก
              const allDayRoles = Object.values(ROLE_IDS.DAYS || {}).filter(rid => rid && interaction.guild.roles.cache.has(rid));
              const obsoleteDayRoles = allDayRoles.filter(rid => !validApprovedRoles.includes(rid) && guildMember.roles.cache.has(rid));
              if (obsoleteDayRoles.length > 0) {
                await guildMember.roles.remove(obsoleteDayRoles).catch((err) => {
                  console.error('[ROLE REMOVE OBSOLETE ERROR]:', err);
                });
              }

              if (ROLE_IDS.UNVERIFIED && guildMember.roles.cache.has(ROLE_IDS.UNVERIFIED)) {
                await guildMember.roles.remove(ROLE_IDS.UNVERIFIED).catch(() => {});
              }

              const shiftLabel = getShiftLabel(member.duty_day);
              const cardUrl = `${getBaseUrl()}/card?id=${member.id}`;
              const dmRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                  .setLabel('🪪 เปิดดูบัตรประจำตัวสารวัตร')
                  .setStyle(ButtonStyle.Link)
                  .setURL(cardUrl)
              );

              const dmEmbed = new EmbedBuilder()
                .setTitle('🎉 ยินดีด้วย! คำขอลงทะเบียนได้รับการอนุมัติแล้ว')
                .setColor('#2ECC71')
                .setDescription(
                  `คุณได้รับการอนุมัติเป็นสารวัตรนักเรียนโรงเรียนพระนารายณ์เรียบร้อยแล้ว\n\n` +
                  `🆔 **รหัสประจำตัว:** \`[${dutyId}]\`\n` +
                  `👤 **ชื่อเล่น:** คุณ**${member.nickname}** (${member.first_name})\n` +
                  `📅 **รอบการปฏิบัติหน้าที่:** **${shiftLabel}**\n\n` +
                  `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
                  `🪪 **บัตรประจำตัวดิจิทัล 3D:** พร้อมใช้งานแล้ว สามารถกดเปิดดูบัตรได้ที่ปุ่มด้านล่าง\n` +
                  `*(หากต้องการอัปเดตรูปถ่ายใหม่ สามารถส่งรูปเข้ามาในห้องลงทะเบียนได้ตลอดเวลา)*`
                )
                .setFooter({ text: 'คณะกรรมการสารวัตรนักเรียน โรงเรียนพระนารายณ์' });

              if (member.profile_image_url) {
                dmEmbed.setThumbnail(member.profile_image_url);
              }

              await guildMember.send({ embeds: [dmEmbed], components: [dmRow] }).catch(() => {});
            }
          } catch (e) {
            console.warn('Error applying approved member roles/DM:', e.message);
          }
        }

        const shiftLabel = getShiftLabel(member.duty_day);
        const approvedEmbed = new EmbedBuilder()
          .setTitle('✅ อนุมัติสารวัตรนักเรียนเรียบร้อยแล้ว')
          .setColor('#2ECC71')
          .setDescription(
            `สารวัตรนักเรียนได้รับการตรวจสอบและอนุมัติเข้าสู่ระบบอย่างเป็นทางการ\n\n` +
            `🆔 **รหัสประจำตัว:** \`[${dutyId}]\`\n` +
            `👤 **ชื่อ-สกุล:** ${member.first_name} ${member.last_name} (**${member.nickname}**)\n` +
            `📅 **ผลัดเวร:** **${shiftLabel}**\n` +
            `💬 **ผู้ใช้งาน:** <@${member.discord_id}>\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `👮 **ผู้อนุมัติ:** <@${interaction.user.id}>\n` +
            `⏰ **เวลาอนุมัติ:** <t:${Math.floor(Date.now() / 1000)}:F>${roleErrorNote}`
          )
          .setFooter({ text: 'บันทึกการอนุมัติเสร็จสมบูรณ์ • โรงเรียนพระนารายณ์' })
          .setTimestamp();

        await interaction.editReply({
          embeds: [approvedEmbed],
          content: null,
          components: []
        });
      }

      if (interaction.customId.startsWith('btn_reject_member_')) {
        const memberId = interaction.customId.replace('btn_reject_member_', '');
        const { data: member } = await supabase.from('members').select('*').eq('id', memberId).maybeSingle();

        // 🧹 ลบข้อความการ์ดยืนยันในห้องลงทะเบียนทันทีเมื่อถูกปฏิเสธคำขอ
        await deleteRegistrationPromptMessage(memberId, interaction, member);

        await supabase.from('members').update({ status: 'REJECTED' }).eq('id', memberId);

        if (member && member.discord_id) {
          try {
            const guildMember = await interaction.guild.members.fetch(member.discord_id).catch(() => null);
            if (guildMember && typeof guildMember.send === 'function') {
              const dmRejectEmbed = new EmbedBuilder()
                .setTitle('⚠️ ผลการพิจารณาการลงทะเบียนสารวัตร')
                .setColor('#E74C3C')
                .setDescription(
                  `สวัสดีครับคุณ **${member.nickname || member.first_name}**\n\n` +
                  `คำขอลงทะเบียนสารวัตรนักเรียนของคุณ **ไม่ผ่านการอนุมัติ** ในครั้งนี้\n` +
                  `หากต้องการสอบถามเพิ่มเติมหรือลงทะเบียนใหม่ โปรดติดต่อคณะผู้บริหาร หรือลงทะเบียนใหม่อีกครั้งที่ห้อง <#${VERIFY_CHANNEL_ID || '1567570864835264542'}>`
                )
                .setFooter({ text: 'คณะกรรมการสารวัตรนักเรียน โรงเรียนพระนารายณ์' });
              await guildMember.send({ embeds: [dmRejectEmbed] }).catch(() => {});
            }
          } catch (e) {}
        }

        const rejectedEmbed = new EmbedBuilder()
          .setTitle('❌ ปฏิเสธคำขอลงทะเบียนสารวัตร')
          .setColor('#95A5A6')
          .setDescription(
            `คำขอลงทะเบียนนี้ถูกปฏิเสธโดยผู้บริหาร\n\n` +
            `👤 **ผู้ขอลงทะเบียน:** ${member.first_name} ${member.last_name} (**${member.nickname}**)\n` +
            `💬 **ผู้ใช้งาน:** <@${member.discord_id || 'ไม่ระบุ'}>\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `👮 **ผู้ปฏิเสธ:** <@${interaction.user.id}>\n` +
            `⏰ **เวลาที่ทำรายการ:** <t:${Math.floor(Date.now() / 1000)}:F>`
          )
          .setFooter({ text: 'คำขอถูกระงับ/ยกเลิก • โรงเรียนพระนารายณ์' })
          .setTimestamp();

        await interaction.editReply({
          embeds: [rejectedEmbed],
          content: null,
          components: []
        });
      }
    }

  return UNHANDLED;
}

module.exports = { handleVerifyInteractions };
