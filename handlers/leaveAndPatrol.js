const fs = require('fs');
const path = require('path');

async function handleLeaveAndPatrolInteractions(interaction, ctx) {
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

    if (interaction.isButton() && (interaction.customId === 'btn_request_attendance' || interaction.customId === 'btn_request_attendance_all')) {
      if (interaction.customId === 'btn_request_attendance_all') {
        await interaction.deferReply({ ephemeral: true });

        const { data: members, error } = await supabase
          .from('members')
          .select('*')
          .eq('status', 'ACTIVE')
          .order('duty_day', { ascending: true })
          .order('duty_id', { ascending: true });

        if (error) throw error;

        if (!members || members.length === 0) {
          await interaction.editReply({
            content: '⚠️ ไม่พบข้อมูลสมาชิกในระบบ'
          });
          return;
        }

        const { data: leadershipAssignments, error: leadershipError } = await supabase
          .from('shift_leadership').select('member_id, shift_code, position');
        if (leadershipError) throw leadershipError;

        const htmlContent = generateCombinedAttendanceSheetHTML(members, leadershipAssignments || []);
        const tempId = storeTempAttendanceSheet(htmlContent, 'ขอรวมทุกรอบเวร');
        const onlineUrl = `${getBaseUrl()}/sheet/${tempId}`;

        const buffer = Buffer.from(htmlContent, 'utf-8');
        const attachment = new AttachmentBuilder(buffer, { name: 'ตารางเช็คชื่อ_รวมทุกเวร_12สัปดาห์.html' });

        const embed = new EmbedBuilder()
        .setTitle('📄 ตารางเช็คชื่อ: รวม 6 ผลัด (M, T, W, Th, F, S)')
          .setDescription(
            `เวร: รวม 6 ผลัด (วันจันทร์ - ศุกร์ และเวรพิเศษ S)\n` +
            `สมาชิกทั้งหมด: ${members.length} นาย\n` +
            `ลิงก์ออนไลน์: ${onlineUrl}\n` +
            `อายุลิงก์: 30 นาที (ลบอัตโนมัติ)\n` +
            `พิมพ์: เปิดลิงก์หรือไฟล์ HTML กด Ctrl+P`
          )
          .setColor('#1ABC9C');

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel('🌐 เปิดดู / สั่งพิมพ์ออนไลน์')
            .setStyle(ButtonStyle.Link)
            .setURL(onlineUrl),
          new ButtonBuilder()
            .setLabel('⚡ สแกนเช็คชื่อด้วย AI')
            .setStyle(ButtonStyle.Link)
            .setURL(`${getWebDashboardUrl()}/attendance-scan`)
        );

        await interaction.editReply({
          content: null,
          embeds: [embed],
          files: [attachment],
          components: [row]
        });
        return;
      }

      // If btn_request_attendance: show Select Menu with 'ALL' option
      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId('select_attendance_sheet_day')
        .setPlaceholder('📅 เลือกเวรที่ต้องการพิมพ์ใบตารางเช็คชื่อ')
        .addOptions([
          { label: '📑 ขอรวม (ทุกรอบเวร M, T, W, Th, F)', value: 'ALL', description: 'รวมสมาชิกทุกรอบเวรในเอกสารเดียว (5 กะ วันจันทร์ - ศุกร์)', emoji: '📑' },
          { label: 'วันจันทร์ (M)', value: 'M', description: 'ใบเช็คชื่อสารวัตรเวรวันจันทร์', emoji: '🔵' },
          { label: 'วันอังคาร (T)', value: 'T', description: 'ใบเช็คชื่อสารวัตรเวรวันอังคาร', emoji: '🟣' },
          { label: 'วันพุธ (W)', value: 'W', description: 'ใบเช็คชื่อสารวัตรเวรวันพุธ', emoji: '🟢' },
          { label: 'วันพฤหัสบดี (Th)', value: 'Th', description: 'ใบเช็คชื่อสารวัตรเวรวันพฤหัสบดี', emoji: '🟠' },
          { label: 'วันศุกร์ (F)', value: 'F', description: 'ใบเช็คชื่อสารวัตรเวรวันศุกร์', emoji: '🔴' }
        ]);

      const row = new ActionRowBuilder().addComponents(selectMenu);
      await interaction.reply({
        content: 'เลือกเวรที่ต้องการสร้างใบตารางเช็คชื่อ A4 (12 สัปดาห์):',
        components: [row],
        ephemeral: true
      });
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'select_attendance_sheet_day') {
      await interaction.deferUpdate();
      const selectedDay = canonicalShiftCode(interaction.values[0]);

      if (selectedDay === 'ALL') {
        const { data: members, error } = await supabase
          .from('members')
          .select('*')
          .eq('status', 'ACTIVE')
          .order('duty_day', { ascending: true })
          .order('duty_id', { ascending: true });

        if (error) throw error;

        if (!members || members.length === 0) {
          await interaction.followUp({
            content: '⚠️ ไม่พบข้อมูลสมาชิกในระบบ',
            ephemeral: true
          });
          return;
        }

        const { data: leadershipAssignments, error: leadershipError } = await supabase
          .from('shift_leadership').select('member_id, shift_code, position');
        if (leadershipError) throw leadershipError;

        const htmlContent = generateCombinedAttendanceSheetHTML(members, leadershipAssignments || []);
        const tempId = storeTempAttendanceSheet(htmlContent, 'รวมทุกรอบเวร');
        const onlineUrl = `${getBaseUrl()}/sheet/${tempId}`;

        const buffer = Buffer.from(htmlContent, 'utf-8');
        const attachment = new AttachmentBuilder(buffer, { name: 'ตารางเช็คชื่อ_รวมทุกเวร_12สัปดาห์.html' });

        const embed = new EmbedBuilder()
          .setTitle('📄 ตารางเช็คชื่อ: รวม 6 ผลัด (M, T, W, Th, F, S)')
          .setDescription(
            `เวร: รวม 6 ผลัด (วันจันทร์ - ศุกร์ และเวรพิเศษ S)\n` +
            `สมาชิกทั้งหมด: ${members.length} นาย\n` +
            `ลิงก์ออนไลน์: ${onlineUrl}\n` +
            `อายุลิงก์: 30 นาที (ลบอัตโนมัติ)\n` +
            `พิมพ์: เปิดลิงก์หรือไฟล์ HTML กด Ctrl+P`
          )
          .setColor('#1ABC9C');

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel('🌐 เปิดดู / สั่งพิมพ์ออนไลน์')
            .setStyle(ButtonStyle.Link)
            .setURL(onlineUrl),
          new ButtonBuilder()
            .setLabel('⚡ สแกนเช็คชื่อด้วย AI')
            .setStyle(ButtonStyle.Link)
            .setURL(`${getWebDashboardUrl()}/attendance-scan`)
        );

        await interaction.editReply({
          content: null,
          embeds: [embed],
          files: [attachment],
          components: [row]
        });
        return;
      }

      // Single Day
      // Single Day: ดึงทั้งเวรปกติ และสารวัตรเวรพิเศษที่สังกัดวันนี้ (เช่น M และ MS)
      const targetDays = selectedDay === 'S'
        ? ['S', 'MS', 'TS', 'WS', 'ThS', 'ThS', 'FS']
        : [selectedDay, selectedDay === 'Th' ? 'ThS' : `${selectedDay}S`, ...(selectedDay === 'Th' ? ['ThS'] : [])];

      const { data: members, error } = await supabase
        .from('members')
        .select('*')
        .in('duty_day', expandDutyDayAliases(targetDays))
        .eq('status', 'ACTIVE')
        .order('duty_id', { ascending: true });

      if (error) throw error;

      const { data: leadershipAssignments, error: leadershipError } = await supabase
        .from('shift_leadership').select('member_id, shift_code, position');
      if (leadershipError) throw leadershipError;

      const dayText = getDayName(selectedDay);

      if (!members || members.length === 0) {
        await interaction.followUp({
          content: `⚠️ ไม่พบสมาชิกใน ${dayText}`,
          ephemeral: true
        });
        return;
      }

      const htmlContent = generateAttendanceSheetHTML(selectedDay, dayText, members, leadershipAssignments || []);
      const tempId = storeTempAttendanceSheet(htmlContent, dayText);
      const onlineUrl = `${getBaseUrl()}/sheet/${tempId}`;

      const buffer = Buffer.from(htmlContent, 'utf-8');
      const attachment = new AttachmentBuilder(buffer, { name: `ตารางเช็คชื่อ_เวร_${selectedDay}.html` });

      const head = getShiftLeader(members, leadershipAssignments, selectedDay, 'HEAD');
      const deputy = getShiftLeader(members, leadershipAssignments, selectedDay, 'DEPUTY');

      const headText = head ? `[${head.duty_id}] ${head.nickname} (${head.first_name} ${head.last_name})` : 'ยังไม่ได้แต่งตั้ง';
      const deputyText = deputy ? `[${deputy.duty_id}] ${deputy.nickname} (${deputy.first_name} ${deputy.last_name})` : 'ยังไม่ได้แต่งตั้ง';

      const embed = new EmbedBuilder()
        .setTitle(`📄 ตารางเช็คชื่อ: ${dayText} (${selectedDay})`)
        .setDescription(
          `เวร: ${dayText} (${selectedDay})\n` +
          `สมาชิก: ${members.length} นาย\n` +
          `หัวหน้าเวร: ${headText}\n` +
          `รองหัวหน้าเวร: ${deputyText}\n` +
          `ลิงก์ออนไลน์: ${onlineUrl}\n` +
          `อายุลิงก์: 30 นาที (ลบอัตโนมัติ)\n` +
          `พิมพ์: เปิดลิงก์หรือไฟล์ HTML กด Ctrl+P`
        )
        .setColor('#1ABC9C');

      const linkRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('🌐 เปิดดู / สั่งพิมพ์ออนไลน์')
          .setStyle(ButtonStyle.Link)
          .setURL(onlineUrl),
        new ButtonBuilder()
          .setLabel('⚡ สแกนเช็คชื่อด้วย AI')
          .setStyle(ButtonStyle.Link)
          .setURL(`${getWebDashboardUrl()}/attendance-scan?shift=${selectedDay}`)
      );

      await interaction.editReply({
        content: null,
        embeds: [embed],
        files: [attachment],
        components: [linkRow]
      });
    }

    // 5. ขอลาเวร (ด่วน รวดเร็ว เลือกประเภทได้ทันที)
    if (interaction.isButton() && (interaction.customId === 'btn_request_leave' || interaction.customId === 'btn_service_request_leave' || interaction.customId.startsWith('btn_dm_quick_leave_'))) {
      await interaction.deferReply({ ephemeral: true });
      let member = null;
      if (interaction.customId.startsWith('btn_dm_quick_leave_')) {
        const memId = interaction.customId.replace('btn_dm_quick_leave_', '');
        const { data } = await supabase.from('members').select('*').eq('id', memId).maybeSingle();
        member = data;
      } else {
        const { data } = await supabase.from('members').select('*').eq('discord_id', interaction.user.id).eq('status', 'ACTIVE').maybeSingle();
        member = data;
      }

      if (!member) {
        await interaction.editReply({
          content: '⚠️ ไม่พบข้อมูลสารวัตรในระบบ กรุณายืนยันตัวตนในห้อง `#ยืนยันตัวตน` ก่อนครับ'
        });
        return;
      }

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_pick_leave_${member.id}_sick`)
          .setLabel('🤒 ลาป่วย')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId(`btn_pick_leave_${member.id}_personal`)
          .setLabel('📝 ลากิจ')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`btn_pick_leave_${member.id}_exam`)
          .setLabel('📚 ติดสอบ/เรียน')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`btn_pick_leave_${member.id}_other`)
          .setLabel('🔄 ภารกิจอื่น')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.editReply({
        content: `### 📝 **แบบฟอร์มขอลาเวรด่วน [${member.duty_id || 'สารวัตร'}]**\n` +
                 `คุณ **${member.nickname}** (${member.first_name})\n` +
                 `โปรดกดเลือกประเภทการลาด้านล่าง เพื่อระบุหมายเหตุ/เหตุผล:`,
        components: [row]
      });
      return;
    }

    // เมื่อเลือกประเภทการลา -> เปิด Modal กรอกหมายเหตุสั้นๆ
    if (interaction.isButton() && interaction.customId.startsWith('btn_pick_leave_')) {
      const parts = interaction.customId.replace('btn_pick_leave_', '').split('_');
      const memberId = parts[0];
      const typeKey = parts[1] || 'personal';

      const typeMap = {
        sick: 'ลาป่วย',
        personal: 'ลากิจ',
        exam: 'ติดสอบ/ภารกิจการเรียน',
        other: 'ภารกิจอื่น/สลับเวร'
      };
      const typeName = typeMap[typeKey] || 'ลากิจ';

      const modal = new ModalBuilder()
        .setCustomId(`modal_quick_leave_${memberId}_${typeKey}`)
        .setTitle(`ขอลาเวร: ${typeName}`.slice(0, 45));

      const reasonInput = new TextInputBuilder()
        .setCustomId('input_leave_reason')
        .setLabel('หมายเหตุ / เหตุผลการลา')
        .setPlaceholder('ระบุเหตุผลความจำเป็น เช่น มีไข้สูง ไปพบแพทย์ / ติดธุระครอบครัว')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true);

      const substituteInput = new TextInputBuilder()
        .setCustomId('input_substitute')
        .setLabel('สารวัตรที่เข้าเวรแทน (ถ้ามีระบุ)')
        .setPlaceholder('เช่น [TS2] กาย หรือระบุว่า ไม่มี')
        .setStyle(TextInputStyle.Short)
        .setRequired(false);

      modal.addComponents(
        new ActionRowBuilder().addComponents(reasonInput),
        new ActionRowBuilder().addComponents(substituteInput)
      );

      await interaction.showModal(modal);
      return;
    }

    if (interaction.isModalSubmit() && (interaction.customId.startsWith('modal_quick_leave_') || interaction.customId.startsWith('modal_submit_leave_') || interaction.customId.startsWith('modal_dm_quick_leave_'))) {
      await interaction.deferReply({ ephemeral: true });

      let memberId = '';
      let typeKey = 'personal';

      if (interaction.customId.startsWith('modal_quick_leave_')) {
        const parts = interaction.customId.replace('modal_quick_leave_', '').split('_');
        memberId = parts[0];
        typeKey = parts[1] || 'personal';
      } else if (interaction.customId.startsWith('modal_submit_leave_')) {
        memberId = interaction.customId.replace('modal_submit_leave_', '');
      } else if (interaction.customId.startsWith('modal_dm_quick_leave_')) {
        memberId = interaction.customId.replace('modal_dm_quick_leave_', '');
      }

      const typeMap = {
        sick: 'ลาป่วย',
        personal: 'ลากิจ',
        exam: 'ติดสอบ/ภารกิจการเรียน',
        other: 'ภารกิจอื่น'
      };

      const reason = interaction.fields.getTextInputValue('input_leave_reason').trim();
      const substitute = interaction.fields.fields.has('input_substitute') ? (interaction.fields.getTextInputValue('input_substitute').trim() || '-') : '-';
      const todayStr = `วันนี้ (${new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })})`;
      const leaveDate = interaction.fields.fields.has('input_leave_date') ? interaction.fields.getTextInputValue('input_leave_date').trim() : todayStr;
      const shiftPeriod = interaction.fields.fields.has('input_shift_period') ? interaction.fields.getTextInputValue('input_shift_period').trim() : 'ทั้งวัน';
      const leaveType = interaction.fields.fields.has('input_leave_type') ? interaction.fields.getTextInputValue('input_leave_type').trim() : (typeMap[typeKey] || 'ลากิจ');

      const { data: member } = await supabase.from('members').select('*').eq('id', memberId).single();

      await supabase.from('leave_requests').insert({
        member_id: member.id,
        duty_day: member.duty_day,
        leave_date: leaveDate,
        shift_period: shiftPeriod,
        leave_type: leaveType,
        reason: reason,
        substitute_name: substitute,
        status: 'NOTIFIED'
      });

      // 🚀 ส่งและอัปเดตการ์ดสรุปยอดลาเวรประจำผลัดแบบ Realtime รวมเป็น Card เดียวให้หัวหน้าเวรและห้องเวร
      const targetGuild = interaction.guild || client.guilds.cache.get(process.env.GUILD_ID) || client.guilds.cache.first();
      await broadcastConsolidatedShiftLeaveCard(targetGuild, member.duty_day, {
        member_id: member.id,
        nickname: member.nickname,
        first_name: member.first_name,
        last_name: member.last_name,
        duty_id: member.duty_id,
        grade_class: member.grade_class,
        leave_type: leaveType,
        shift_period: shiftPeriod,
        reason: reason,
        substitute: substitute
      }, `👮 [${member.duty_id || 'สารวัตร'}] คุณ${member.nickname}`);

      const baseDay = baseDutyDay(member.duty_day);
      await interaction.editReply({
        content: `# ✅ ส่งคำขอลาเวรเรียบร้อยแล้ว\n` +
                 `- **ผู้ขอลา:** [${member.duty_id || 'สารวัตร'}] คุณ${member.nickname} (${member.first_name})\n` +
                 `- **ผลัดเวร:** เวร${DAY_NAMES[baseDay] || member.duty_day} (${shiftPeriod})\n` +
                 `- **ประเภท:** ${leaveType} (เหตุผล: ${reason})\n` +
                 `━━━━━━━━━━━━━━━━━━━━\n` +
                 `📋 **การ์ดสรุปยอดเวร:** ระบบได้รวบรวมข้อมูลให้อยู่ในการ์ดเดียว และอัปเดตแบบ Realtime ไปยังห้องเวรและหัวหน้าเวรเรียบร้อยแล้ว!`
      });
      return;
    }

    // -------------------------------------------------------------
    // 5.0.1 ศูนย์บริการสารวัตร: ปุ่ม +ขออนุญาตออกตรวจ (Step-by-Step Flow)
    // -------------------------------------------------------------
    if (interaction.isButton() && interaction.customId === 'btn_service_request_inspection') {
      await interaction.deferReply({ ephemeral: true });
      const member = await fetchActiveMemberOrWarn(interaction);
      if (!member) return;

      const draft = getInspectionDraft(interaction.user.id);
      draft.target = null;
      draft.partnerIds = [];
      draft.partnersText = 'ปฏิบัติหน้าที่คนเดียว';
      draft.period = getDutyPeriodNow();
      draft.updatedAt = Date.now();

      const panel = buildStep1Panel(member, interaction.user);
      await interaction.editReply(panel);
      return;
    }

    // สเตป 1: เลือกสถานที่
    if (interaction.isButton() && interaction.customId.startsWith('btn_insp_loc_')) {
      if (interaction.customId === 'btn_insp_loc_custom') {
        const modal = new ModalBuilder()
          .setCustomId('modal_service_request_inspection')
          .setTitle('📋 ระบุจุดตรวจที่ต้องการออกตรวจ'.slice(0, 45));

        const targetInput = new TextInputBuilder()
          .setCustomId('input_insp_target')
          .setLabel('สถานที่ / จุดตรวจที่ต้องการออกตรวจ')
          .setPlaceholder('เช่น หลังอาคาร 4, ลานกิจกรรม, ห้องโสต')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        modal.addComponents(new ActionRowBuilder().addComponents(targetInput));
        await interaction.showModal(modal);
        return;
      }

      const locMap = {
        btn_insp_loc_canteen: 'โรงอาหาร',
        btn_insp_loc_bldg3: 'หลังอาคาร 3',
        btn_insp_loc_coop: 'สหกรณ์',
        btn_insp_loc_toilet: 'บริเวณห้องน้ำ'
      };
      const chosenLoc = locMap[interaction.customId] || 'พื้นที่โรงเรียน';

      const draft = getInspectionDraft(interaction.user.id);
      draft.target = chosenLoc;
      draft.updatedAt = Date.now();

      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const panel = buildStep2Panel(member, draft, interaction.user);
      await interaction.update({ embeds: panel.embeds, components: panel.components });
      return;
    }

    // สเตป 1 ย้อนกลับมาจากสเตป 2
    if (interaction.isButton() && interaction.customId === 'btn_insp_back_step1') {
      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const panel = buildStep1Panel(member, interaction.user);
      await interaction.update({ embeds: panel.embeds, components: panel.components });
      return;
    }

    // สเตป 2 ย้อนกลับมาจากเลือกเพื่อน
    if (interaction.isButton() && interaction.customId === 'btn_insp_back_step2') {
      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const draft = getInspectionDraft(interaction.user.id);
      const panel = buildStep2Panel(member, draft, interaction.user);
      await interaction.update({ embeds: panel.embeds, components: panel.components });
      return;
    }

    // สเตป 2: เลือก "ออกตรวจคนเดียว" -> สร้างห้องตรวจทันที!
    if (interaction.isButton() && interaction.customId === 'btn_insp_partner_solo') {
      await interaction.deferUpdate();

      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const draft = getInspectionDraft(interaction.user.id);
      await createInspectionTicket(interaction, {
        target: draft.target || 'พื้นที่โรงเรียน',
        period: draft.period || getDutyPeriodNow(),
        officers: 'ปฏิบัติหน้าที่คนเดียว',
        partnerIds: [],
        member
      });

      inspectionDrafts.delete(interaction.user.id);
      return;
    }

    // สเตป 2: เลือก "มีเพื่อนร่วมตรวจ" -> แสดง UserSelectMenu
    if (interaction.isButton() && interaction.customId === 'btn_insp_partner_pick') {
      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const draft = getInspectionDraft(interaction.user.id);
      const panel = buildStep2WithFriendPanel(member, draft, interaction.user);
      await interaction.update({ embeds: panel.embeds, components: panel.components });
      return;
    }

    // สเตป 2: เมื่อเลือกเพื่อนจาก UserSelectMenu -> สร้างห้องตรวจทันทีพร้อมดึงเพื่อนเข้าเธรด!
    if (interaction.isUserSelectMenu() && interaction.customId === 'select_insp_friends') {
      await interaction.deferUpdate();

      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const draft = getInspectionDraft(interaction.user.id);
      const partnerIds = interaction.values || [];
      const officersText = partnerIds.length > 0
        ? partnerIds.map(id => `<@${id}>`).join(', ')
        : 'ปฏิบัติหน้าที่คนเดียว';

      await createInspectionTicket(interaction, {
        target: draft.target || 'พื้นที่โรงเรียน',
        period: draft.period || getDutyPeriodNow(),
        officers: officersText,
        partnerIds,
        member
      });

      inspectionDrafts.delete(interaction.user.id);
      return;
    }

    // รับข้อมูลจาก Modal พิมพ์จุดตรวจเอง -> ข้ามไปสเตป 2 (เลือกเพื่อน)
    if (interaction.isModalSubmit() && interaction.customId === 'modal_service_request_inspection') {
      const target = interaction.fields.getTextInputValue('input_insp_target').trim();
      const draft = getInspectionDraft(interaction.user.id);
      draft.target = target;
      draft.updatedAt = Date.now();

      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const panel = buildStep2Panel(member, draft, interaction.user);
      await interaction.reply({ ...panel, ephemeral: true });
      return;
    }

    // -------------------------------------------------------------
    // 5.0.1.0 ปุ่มอนุมัติการออกตรวจ (เฉพาะผู้นำ/หัวหน้า)
    // -------------------------------------------------------------
    if (interaction.isButton() && interaction.customId.startsWith('btn_approve_insp_')) {
      const caseId = interaction.customId.replace('btn_approve_insp_', '');

      // ตรวจสอบสิทธิ์ผู้นำ (ประธาน / รองประธาน / หัวหน้าเวร / รองหัวหน้าเวร / Admin)
      const isLeader = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                       interaction.guild?.ownerId === interaction.user.id ||
                       interaction.member?.roles.cache.some(r => r.name.includes('ประธาน') || r.name.includes('หัวหน้า'));

      if (!isLeader) {
        await interaction.reply({
          content: '⛔ **ขออภัย:** เฉพาะประธาน, รองประธาน, หัวหน้าเวร หรือรองหัวหน้าเวรเท่านั้นที่มีสิทธิ์กดอนุมัติเคสนี้',
          ephemeral: true
        });
        return;
      }

      await interaction.deferUpdate();

      const { data: c } = await supabase.from('cases').select('*').eq('case_id', caseId).maybeSingle();

      if (!c) {
        await interaction.followUp({ content: '⚠️ ไม่พบข้อมูลเคสในระบบ', ephemeral: true });
        return;
      }

      if (c.status === 'IN_PROGRESS' || c.status === 'RESOLVED') {
        await interaction.followUp({ content: 'ℹ️ เคสนี้ได้รับการอนุมัติไปแล้วก่อนหน้านี้', ephemeral: true });
        return;
      }

      // ดึงข้อมูลสารวัตรผู้ขอ
      let requestingMember = null;
      if (c.assigned_officer_id) {
        const { data: m } = await supabase.from('members').select('*').eq('id', c.assigned_officer_id).maybeSingle();
        requestingMember = m;
      }
      if (!requestingMember && c.reporter_discord_id) {
        const { data: m } = await supabase.from('members').select('*').eq('discord_id', c.reporter_discord_id).order('updated_at', { ascending: false }).limit(1).maybeSingle();
        requestingMember = m;
      }
      const officerDisplay = requestingMember
        ? `[${requestingMember.duty_id || 'สารวัตร'}] คุณ${requestingMember.nickname} (${requestingMember.first_name} ${requestingMember.last_name || ''})`
        : (c.reporter_name || 'สารวัตรเวร');
      // 🌟 ใช้รูปโปรไฟล์ที่สารวัตรส่งในช่องส่งรูปเป็นหลัก
      const officerPhoto = requestingMember?.profile_image_url || requestingMember?.photo_url || requestingMember?.profile_photo_url || null;

      // 🌟 ดึงข้อมูลและรูปโปรไฟล์ที่หัวหน้าผู้อนุมัติเคยส่งในช่องส่งรูป
      let approverMember = null;
      try {
        const { data: am } = await supabase.from('members').select('*').eq('discord_id', interaction.user.id).order('updated_at', { ascending: false }).limit(1).maybeSingle();
        approverMember = am;
      } catch (e) {}

      const approverName = approverMember
        ? `[${approverMember.duty_id || 'หัวหน้า'}] คุณ${approverMember.nickname} (${approverMember.first_name} ${approverMember.last_name || ''})`
        : (interaction.member?.displayName || interaction.user.username);
      const approverPhoto = approverMember?.profile_image_url || approverMember?.photo_url || approverMember?.profile_photo_url || interaction.user.displayAvatarURL({ dynamic: true, size: 512 });

      // อัปเดตสถานะใน Supabase
      await supabase.from('cases').update({
        status: 'IN_PROGRESS',
        resolution_notes: (c.resolution_notes ? c.resolution_notes + '\n' : '') + `[อนุมัติโดย ${approverName} (<@${interaction.user.id}>) เมื่อ ${new Date().toLocaleString('th-TH')}]`
      }).eq('case_id', caseId);

      // สร้าง Approved Embed
      const approvedEmbed = new EmbedBuilder()
        .setTitle('✅ [อนุมัติการออกตรวจเรียบร้อยแล้ว]')
        .setAuthor({ name: `ผู้อนุมัติ: ${approverName}`, iconURL: approverPhoto })
        .setThumbnail(approverPhoto)
        .setDescription(
          `# 🟢 อนุญาตให้สารวัตรออกตรวจพื้นที่ได้ทันที!\n\n` +
          `👮 **สารวัตรผู้ปฏิบัติหน้าที่:** ${officerDisplay}\n` +
          `👑 **ผู้อนุมัติ:** **${approverName}** (<@${interaction.user.id}>)\n` +
          `⏰ **เวลาอนุมัติ:** <t:${Math.floor(Date.now() / 1000)}:T>\n` +
          `📍 **จุดตรวจ:** **${c.location}**\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `เมื่อทำการตรวจพื้นที่เสร็จสิ้น ให้กดปุ่ม **"🏁 ทำการตรวจเสร็จสิ้น"** ด้านล่างนี้เพื่อบันทึกสรุปผลและส่งคลิป Bodycam`
        )
        .setColor('#2ECC71')
        .setFooter({ text: `SARAWAT PATROL APPROVED • ${caseId} • อนุมัติโดย ${approverName}`, iconURL: officerPhoto || approverPhoto })
        .setTimestamp();

      const finishRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_finish_inspection_${caseId}`)
          .setLabel('🏁 ทำการตรวจเสร็จสิ้น')
          .setStyle(ButtonStyle.Success)
          .setEmoji('🏁')
      );

      // ค้นหาเธรดของเคสนี้
      const guild = interaction.guild;
      const targetThread = interaction.channel.isThread()
        ? interaction.channel
        : guild.channels.cache.find(ch => ch.isThread && ch.isThread() && ch.name.includes(caseId));

      if (targetThread && targetThread.isTextBased()) {
        await targetThread.send({ embeds: [approvedEmbed], components: [finishRow] });
      }

      // ลบข้อความแจ้งเตือนที่ค้างอยู่ในห้องประชุมหัวหน้าและห้องอื่นๆ ทันที
      await cleanUpPendingNotificationMessages(guild, caseId, interaction);
      return;
    }

    // -------------------------------------------------------------
    // 5.0.1.0.1 ปุ่มไม่อนุมัติการออกตรวจ -> เปิด Modal ระบุเหตุผล
    // -------------------------------------------------------------
    if (interaction.isButton() && interaction.customId.startsWith('btn_reject_insp_')) {
      const caseId = interaction.customId.replace('btn_reject_insp_', '');

      const isLeader = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                       interaction.guild?.ownerId === interaction.user.id ||
                       interaction.member?.roles.cache.some(r => r.name.includes('ประธาน') || r.name.includes('หัวหน้า'));

      if (!isLeader) {
        await interaction.reply({
          content: '⛔ **ขออภัย:** เฉพาะประธาน, รองประธาน, หัวหน้าเวร หรือรองหัวหน้าเวรเท่านั้นที่มีสิทธิ์กดปฏิเสธเคสนี้',
          ephemeral: true
        });
        return;
      }

      const modal = new ModalBuilder()
        .setCustomId(`modal_reject_insp_${caseId}`)
        .setTitle(`ไม่อนุมัติการออกตรวจ ${caseId}`.slice(0, 45));

      const reasonInput = new TextInputBuilder()
        .setCustomId('input_reject_reason')
        .setLabel('เหตุผลที่ไม่อนุมัติ')
        .setPlaceholder('ระบุเหตุผล เช่น จุดตรวจนี้มีเวรอื่นรับผิดชอบแล้ว / ให้รอเวลาพัก')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
      await interaction.showModal(modal);
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_reject_insp_')) {
      await interaction.deferUpdate();
      const caseId = interaction.customId.replace('modal_reject_insp_', '');
      const reason = interaction.fields.getTextInputValue('input_reject_reason').trim();
      const approverName = interaction.member?.displayName || interaction.user.username;

      await supabase.from('cases').update({
        status: 'REJECTED',
        resolution_notes: `[ไม่อนุมัติโดย ${approverName}]: ${reason}`
      }).eq('case_id', caseId);

      const rejectEmbed = new EmbedBuilder()
        .setTitle(`❌ [ไม่อนุมัติการออกตรวจ]`)
        .setDescription(
          `# ⛔ คำขอออกตรวจพื้นที่ไม่ได้รับการอนุมัติ\n\n` +
          `👑 **ผู้พิจารณา:** **${approverName}** (<@${interaction.user.id}>)\n` +
          `📝 **เหตุผลที่ไม่อนุมัติ:**\n> ${reason}\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `*(เคสนี้ถูกปิดการดำเนินการแล้ว สารวัตรสามารถเปิดเคสใหม่ได้หากต้องการ)*`
        )
        .setColor('#E74C3C')
        .setFooter({ text: `PATROL REJECTED • ${caseId}` });

      const guild = interaction.guild;
      const targetThread = interaction.channel.isThread()
        ? interaction.channel
        : guild.channels.cache.find(ch => ch.isThread && ch.isThread() && ch.name.includes(caseId));

      if (targetThread && targetThread.isTextBased()) {
        await targetThread.send({ embeds: [rejectEmbed] });
        await targetThread.setLocked(true).catch(() => {});
        await targetThread.setArchived(true).catch(() => {});
      }

      // ลบข้อความแจ้งเตือนที่ค้างอยู่ในห้องประชุมหัวหน้าและห้องอื่นๆ ทันที
      await cleanUpPendingNotificationMessages(guild, caseId, interaction);
      return;
    }

    // -------------------------------------------------------------
    // 5.0.1.1 ปุ่มทำการตรวจเสร็จสิ้น -> เปิด Modal กรอกสรุปผล
    // -------------------------------------------------------------
    if (interaction.isButton() && interaction.customId.startsWith('btn_finish_inspection_')) {
      const caseId = interaction.customId.replace('btn_finish_inspection_', '');

      const modal = new ModalBuilder()
        .setCustomId(`modal_finish_insp_${caseId}`)
        .setTitle(`🏁 บันทึกสรุปผลการออกตรวจ ${caseId}`.slice(0, 45));

      const summaryInput = new TextInputBuilder()
        .setCustomId('input_insp_summary')
        .setLabel('ผลการตรวจ / สถานการณ์ที่พบ')
        .setPlaceholder('ระบุพฤติการณ์ เช่น สถานการณ์ปกติ เรียบร้อยดี หรือตรวจพบสิ่งผิดระเบียบ...')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true);

      const notesInput = new TextInputBuilder()
        .setCustomId('input_insp_notes')
        .setLabel('หมายเหตุเพิ่มเติม (ถ้ามี)')
        .setPlaceholder('เช่น ตักเตือนแล้ว, ยึดของกลางส่งฝ่ายปกครอง, หรือระบุว่า ไม่มี')
        .setStyle(TextInputStyle.Short)
        .setRequired(false);

      modal.addComponents(
        new ActionRowBuilder().addComponents(summaryInput),
        new ActionRowBuilder().addComponents(notesInput)
      );

      await interaction.showModal(modal);
      return;
    }

    // -------------------------------------------------------------
    // 5.0.1.2 เมื่อส่ง Modal สรุปผล -> ขึ้น Review Card พร้อมปุ่มส่ง Bodycam และ 3 ปุ่มควบคุม
    // -------------------------------------------------------------
    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_finish_insp_')) {
      await interaction.deferReply();
      const caseId = interaction.customId.replace('modal_finish_insp_', '');
      const summary = interaction.fields.getTextInputValue('input_insp_summary').trim();
      const notes = interaction.fields.fields.has('input_insp_notes')
        ? (interaction.fields.getTextInputValue('input_insp_notes').trim() || '-')
        : '-';

      const { data: c } = await supabase.from('cases').select('*').eq('case_id', caseId).maybeSingle();
      const photoCount = c?.evidence_urls?.length || 0;

      // 🌟 ดึงข้อมูลและรูปโปรไฟล์ที่ส่งในช่องส่งรูปของสารวัตรผู้รายงาน
      let officerMember = null;
      if (c?.assigned_officer_id) {
        const { data: m } = await supabase.from('members').select('*').eq('id', c.assigned_officer_id).maybeSingle();
        officerMember = m;
      }
      if (!officerMember) {
        const { data: m } = await supabase.from('members').select('*').eq('discord_id', interaction.user.id).order('updated_at', { ascending: false }).limit(1).maybeSingle();
        officerMember = m;
      }
      const officerPhoto = officerMember?.profile_image_url || officerMember?.photo_url || officerMember?.profile_photo_url || interaction.user.displayAvatarURL({ dynamic: true, size: 512 });
      const officerDisplay = officerMember
        ? `[${officerMember.duty_id || 'สารวัตร'}] คุณ${officerMember.nickname} (${officerMember.first_name} ${officerMember.last_name || ''})`
        : interaction.user.username;

      // อัปเดตบันทึกร่างผลการตรวจ
      await supabase.from('cases').update({
        resolution_notes: `[สรุปผลการตรวจ]: ${summary}\n[หมายเหตุ]: ${notes}`
      }).eq('case_id', caseId);

      const bodycamUrl = buildBodycamUploadUrl({ caseId, channelId: interaction.channelId, discordId: interaction.user.id });

      const reviewEmbed = new EmbedBuilder()
        .setTitle(`📋 สรุปผลการออกตรวจ: ${caseId}`)
        .setAuthor({ name: `สารวัตรผู้รายงาน: ${officerDisplay}`, iconURL: officerPhoto })
        .setThumbnail(officerPhoto)
        .setDescription(
          `# 🔍 รายงานผลการปฏิบัติหน้าที่\n\n` +
          `📍 **จุดตรวจ:** **${c?.location || '-'}**\n` +
          `📝 **ผลการตรวจ:**\n${summary}\n\n` +
          `📌 **หมายเหตุเพิ่มเติม:**\n${notes}\n\n` +
          `📸 **รูปภาพหลักฐานทั้งหมดในเคส:** ${photoCount} ภาพ\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `📹 **การส่งคลิป Bodycam ผ่าน Google Drive:**\n` +
          `สารวัตรสามารถกดปุ่มสีฟ้าด้านล่างนี้ เพื่อส่งคลิปวิดีโอจากกล้อง Bodycam เข้าสู่คลัง Google Drive ของโรงเรียนได้ทันที!\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `กรุณาตรวจสอบความถูกต้องด้านล่างนี้:\n` +
          `• หากต้องการแนบรูปเพิ่ม กด **"📸 เพิ่มรูปหลักฐาน"**\n` +
          `• หากต้องการแก้ไขข้อความ กด **"✏️ แก้ไขข้อมูล"**\n` +
          `• หากข้อมูลถูกต้องครบถ้วนแล้ว กด **"✅ ยืนยันปิดเคส"**`
        )
        .setColor('#3498DB')
        .setFooter({ text: `PATROL REVIEW • ${caseId}` });

      const reviewRow1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('📹 ส่งคลิป Bodycam (ผ่าน Google Drive)')
          .setStyle(ButtonStyle.Link)
          .setURL(bodycamUrl)
      );

      const reviewRow2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_confirm_close_insp_${caseId}`)
          .setLabel('✅ ยืนยันปิดเคส')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`btn_add_evidence_insp_${caseId}`)
          .setLabel('📸 เพิ่มรูปหลักฐาน')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`btn_edit_summary_insp_${caseId}`)
          .setLabel('✏️ แก้ไขข้อมูล')
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.editReply({ embeds: [reviewEmbed], components: [reviewRow1, reviewRow2] });
      return;
    }

    // -------------------------------------------------------------
    // 5.0.1.3 การจัดการ 3 ปุ่ม: เพิ่มรูป / แก้ไข / ยืนยันปิดเคส
    // -------------------------------------------------------------
    if (interaction.isButton() && interaction.customId.startsWith('btn_add_evidence_insp_')) {
      const caseId = interaction.customId.replace('btn_add_evidence_insp_', '');
      await interaction.reply({
        content: `📸 **สารวัตรสามารถส่งไฟล์ภาพถ่ายหรือคลิปวิดีโอลงในเธรดนี้ได้เลยครับ!**\nระบบจะตรวจจับไฟล์แนบและบันทึกเข้าเคส \`${caseId}\` ให้อัตโนมัติทันที`,
        ephemeral: true
      });
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('btn_edit_summary_insp_')) {
      const caseId = interaction.customId.replace('btn_edit_summary_insp_', '');

      const modal = new ModalBuilder()
        .setCustomId(`modal_finish_insp_${caseId}`)
        .setTitle(`✏️ แก้ไขข้อมูลสรุปผล ${caseId}`.slice(0, 45));

      const summaryInput = new TextInputBuilder()
        .setCustomId('input_insp_summary')
        .setLabel('ผลการตรวจ / สถานการณ์ที่พบ')
        .setPlaceholder('ระบุพฤติการณ์ เช่น สถานการณ์ปกติ เรียบร้อยดี หรือตรวจพบสิ่งผิดระเบียบ...')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true);

      const notesInput = new TextInputBuilder()
        .setCustomId('input_insp_notes')
        .setLabel('หมายเหตุเพิ่มเติม (ถ้ามี)')
        .setPlaceholder('เช่น ตักเตือนแล้ว, ยึดของกลางส่งฝ่ายปกครอง, หรือระบุว่า ไม่มี')
        .setStyle(TextInputStyle.Short)
        .setRequired(false);

      modal.addComponents(
        new ActionRowBuilder().addComponents(summaryInput),
        new ActionRowBuilder().addComponents(notesInput)
      );

      await interaction.showModal(modal);
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('btn_confirm_close_insp_')) {
      await interaction.deferUpdate();
      const caseId = interaction.customId.replace('btn_confirm_close_insp_', '');

      const { data: c } = await supabase.from('cases').select('*').eq('case_id', caseId).maybeSingle();

      await supabase.from('cases').update({
        status: 'RESOLVED',
        resolution_notes: (c?.resolution_notes || '') + `\n[ปิดเคสโดย <@${interaction.user.id}> เมื่อ ${new Date().toLocaleString('th-TH')}]`
      }).eq('case_id', caseId);

      // แก้ไขข้อความในห้องแม่ (Parent Channel)
      if (interaction.channel.isThread && interaction.channel.isThread() && interaction.channel.parent) {
        try {
          const starterMsg = await interaction.channel.fetchStarterMessage().catch(() => null);
          if (starterMsg && starterMsg.embeds.length > 0) {
            const oldEmbed = starterMsg.embeds[0];
            const updatedEmbed = EmbedBuilder.from(oldEmbed)
              .setColor('#2ECC71')
              .setDescription(
                (oldEmbed.description || '').replace(
                  /📊 \*\*สถานะ:\*\* .*/g,
                  `📊 **สถานะ:** ✅ ภารกิจเสร็จสิ้นเรียบร้อยแล้ว`
                ) + `\n\n🏁 **ผลการตรวจ:** ${c?.resolution_notes || 'เสร็จสมบูรณ์'}`
              );
            await starterMsg.edit({ embeds: [updatedEmbed] }).catch(() => {});
          }
        } catch (e) {}
      }

      // ส่งข้อความปิดเคสในเธรด
      await interaction.message.edit({
        content:
          `# 🏁 ปฏิบัติการออกตรวจเคส [${caseId}] เสร็จสิ้นสมบูรณ์!\n` +
          `✅ บันทึกรายงานผลและภาพถ่ายหลักฐานเข้าสู่ฐานข้อมูลเรียบร้อยแล้ว\n` +
          `ขอบคุณสารวัตรทุกนายสำหรับการปฏิบัติหน้าที่อย่างเข้มแข็ง\n` +
          `*(ระบบจะทำการล็อกและจัดเก็บเธรดนี้โดยอัตโนมัติ)*`,
        embeds: [],
        components: []
      }).catch(() => {});

      if (interaction.channel.isThread && interaction.channel.isThread()) {
        await interaction.channel.setLocked(true).catch(() => {});
        await interaction.channel.setArchived(true).catch(() => {});
      }
      await cleanUpPendingNotificationMessages(interaction.guild, caseId, interaction);
      return;
    }

    // -------------------------------------------------------------
    // 5.0.2 ศูนย์บริการสารวัตร: ปุ่ม +ส่งหลักฐานคดี
    // -------------------------------------------------------------
    if (interaction.isButton() && interaction.customId === 'btn_service_submit_evidence') {
      const modal = new ModalBuilder()
        .setCustomId('modal_service_evidence')
        .setTitle('ส่งหลักฐานคดี / บันทึกเหตุการณ์'.slice(0, 45));

      const caseIdInput = new TextInputBuilder()
        .setCustomId('input_case_id')
        .setLabel('รหัสคดี (ระบุ เช่น CASE-1234 หรือเว้นว่าง)')
        .setPlaceholder('ปล่อยว่างไว้หากต้องการให้ระบบสร้างรหัสคดีให้อัตโนมัติ')
        .setStyle(TextInputStyle.Short)
        .setRequired(false);

      const titleInput = new TextInputBuilder()
        .setCustomId('input_case_title')
        .setLabel('หัวข้อเหตุการณ์ / ประเภทคดี')
        .setPlaceholder('เช่น สูบบุหรี่, หนีเรียน, พกสิ่งผิดระเบียบ, ก่อเหตุวิวาท')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const locationInput = new TextInputBuilder()
        .setCustomId('input_case_location')
        .setLabel('สถานที่เกิดเหตุ')
        .setPlaceholder('เช่น หลังอาคาร 3, บริเวณห้องน้ำ, สหกรณ์, โรงอาหาร')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const detailsInput = new TextInputBuilder()
        .setCustomId('input_case_details')
        .setLabel('รายละเอียดพฤติการณ์ / ข้อมูลหลักฐาน')
        .setPlaceholder('บันทึกรายละเอียดเหตุการณ์ จำนวนผู้กระทำผิด หรือสิ่งที่ตรวจพบ...')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(caseIdInput),
        new ActionRowBuilder().addComponents(titleInput),
        new ActionRowBuilder().addComponents(locationInput),
        new ActionRowBuilder().addComponents(detailsInput)
      );

      await interaction.showModal(modal);
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === 'modal_service_evidence') {
      await interaction.deferReply({ ephemeral: true });

      let rawCaseId = interaction.fields.getTextInputValue('input_case_id')?.trim().toUpperCase();
      if (!rawCaseId || !rawCaseId.startsWith('CASE-')) {
        rawCaseId = 'CASE-' + Math.floor(1000 + Math.random() * 9000);
      }
      const caseId = rawCaseId;
      const title = interaction.fields.getTextInputValue('input_case_title').trim();
      const location = interaction.fields.getTextInputValue('input_case_location').trim();
      const details = interaction.fields.getTextInputValue('input_case_details').trim();

      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .maybeSingle();

      const officerName = member
        ? `[${member.duty_id || 'สารวัตร'}] ${member.first_name} (${member.nickname})`
        : (interaction.member?.displayName || interaction.user.username);

      const { data: existingCase } = await supabase.from('cases').select('*').eq('case_id', caseId).maybeSingle();
      if (existingCase) {
        const updatedDesc = existingCase.description + `\n\n[บันทึกเพิ่มเติมโดย ${officerName}]:\n${details}`;
        await supabase.from('cases').update({
          description: updatedDesc,
          resolution_notes: (existingCase.resolution_notes ? existingCase.resolution_notes + '\n' : '') + `[อัปเดตหลักฐานโดย ${officerName}]`
        }).eq('case_id', caseId);
      } else {
        await supabase.from('cases').insert({
          case_id: caseId,
          reporter_email: member?.email || `${interaction.user.id}@discord.local`,
          reporter_name: officerName,
          incident_date_time: new Date().toISOString(),
          location: location,
          category: title,
          description: `[บันทึกหลักฐานคดีโดยสารวัตร]\nผู้รายงาน: ${officerName} (<@${interaction.user.id}>)\nหัวข้อ: ${title}\nสถานที่: ${location}\nรายละเอียด: ${details}`,
          status: 'PENDING',
          assigned_duty_day: member?.duty_day || null,
          assigned_officer_id: member?.id || null
        });
      }

      const guild = interaction.guild;
      const chIncident = findChannel(guild, '📁│ติดตามและปิดคดี') ||
                         findChannel(guild, '🚨│แจ้งเหตุใหม่-google-form') ||
                         findChannel(guild, 'แจ้งเหตุใหม่') ||
                         findChannel(guild, '👑│ผู้นำ-all-in-one') ||
                         interaction.channel;

      const incidentEmbed = new EmbedBuilder()
        .setTitle(`🚨 [บันทึกหลักฐานคดี] รหัส: ${caseId}`)
        .setDescription(
          `**หัวข้อเหตุการณ์:** ${title}\n` +
          `**สถานที่เกิดเหตุ:** ${location}\n` +
          `**ผู้บันทึก/สารวัตร:** ${officerName} (<@${interaction.user.id}>)\n` +
          `**วันเวลา:** <t:${Math.floor(Date.now() / 1000)}:F>\n\n` +
          `**รายละเอียดพฤติการณ์:**\n${details}\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `📸 **การส่งไฟล์หลักฐาน (รูปภาพ/คลิป):**\n` +
          `สารวัตรสามารถส่งไฟล์ภาพหรือคลิป Bodycam ลงในเธรดด้านล่างนี้ได้โดยตรง ระบบจะบันทึกเข้าคดีอัตโนมัติ!`
        )
        .setColor('#E74C3C')
        .setFooter({ text: `SARAWAT CASE MANAGEMENT • ${caseId}` });

      const actionRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`btn_close_case_${caseId}`)
          .setLabel('📁 ปิดคดี')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setLabel('🌐 อัปโหลดผ่านเว็บ (Bodycam)')
          .setStyle(ButtonStyle.Link)
          .setURL(buildBodycamUploadUrl({ caseId, channelId: interaction.channelId, discordId: interaction.user.id }))
      );

      if (chIncident && chIncident.isTextBased()) {
        const msg = await chIncident.send({ embeds: [incidentEmbed], components: [actionRow] }).catch(() => null);
        if (msg) {
          const thread = await msg.startThread({
            name: `หลักฐาน [${caseId}] ${title.slice(0, 20)}`,
            autoArchiveDuration: 1440
          }).catch(() => null);

          if (thread) {
            await thread.send({
              content: `👮 **<@${interaction.user.id}> กรุณาส่งรูปภาพหลักฐาน, วิดีโอคลิป หรือเอกสารลงในเธรดนี้ได้เลยครับ**\n*(ระบบจะตรวจจับไฟล์และบันทึกเข้าคดี \`${caseId}\` ให้อัตโนมัติ)*`
            }).catch(() => {});
          }
        }
      }

      await interaction.editReply({
        content: `# 📁 บันทึกข้อมูลคดี [${caseId}] เรียบร้อยแล้ว!\n` +
                 `- **หัวข้อเหตุการณ์:** ${title}\n` +
                 `- **สถานที่:** ${location}\n` +
                 `- **ผู้บันทึก:** ${officerName}\n` +
                 `━━━━━━━━━━━━━━━━━━━━\n` +
                 `📸 **ขั้นตอนส่งไฟล์ภาพ/คลิปหลักฐาน:**\n` +
                 `• ส่งไฟล์ลงในเธรดห้องคดี <#${chIncident?.id || interaction.channelId}> ได้ทันที (บอทจะแนบเข้าคดีอัตโนมัติ)\n` +
                 `• หรืออัปโหลดไฟล์ขนาดใหญ่ผ่านหน้าเว็บ: [ระบบอัปโหลดบอดี้แคม](${buildBodycamUploadUrl({ caseId, channelId: interaction.channelId, discordId: interaction.user.id })})`
      });
      return;
    }

  return UNHANDLED;
}

module.exports = { handleLeaveAndPatrolInteractions };
