const fs = require('fs');
const path = require('path');

async function handleAttendanceDispatchAdmin(interaction, ctx) {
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

    if (interaction.isButton() && (
      interaction.customId.startsWith('btn_att_approve_') ||
      interaction.customId.startsWith('btn_att_late_') ||
      interaction.customId.startsWith('btn_att_reject_')
    )) {
      await interaction.deferUpdate();
      const parts = interaction.customId.split('_');
      const actionType = parts[2]; // approve, late, reject
      const dutyId = parts[3];
      const dutyDate = parts[4];

      let newStatus = 'PRESENT';
      let statusTitle = '✅ อนุมัติการเข้าเวรแล้ว (มาปฏิบัติหน้าที่)';
      let statusColor = '#2ECC71';

      if (actionType === 'late') {
        newStatus = 'LATE';
        statusTitle = '⏰ บันทึกสถานะ: มาสาย';
        statusColor = '#E67E22';
      } else if (actionType === 'reject') {
        newStatus = 'ABSENT';
        statusTitle = '❌ ปฏิเสธคำขอ (ขาดเวร)';
        statusColor = '#E74C3C';
      }

      try {
        await supabase.from('attendance_records').update({
          status: newStatus,
          was_manually_edited: true
        }).eq('duty_id', dutyId).eq('duty_date', dutyDate);
      } catch (e) {
        console.warn('[ATTENDANCE-APPROVE-DB-ERR]', e.message);
      }

      const originalEmbed = interaction.message.embeds && interaction.message.embeds[0];
      if (originalEmbed) {
        const updatedEmbed = EmbedBuilder.from(originalEmbed)
          .setColor(statusColor)
          .addFields({
            name: '📌 ผลการตรวจสอบจากผู้นำเวร',
            value: `${statusTitle}\nโดย: <@${interaction.user.id}> เมื่อ ${new Date().toLocaleTimeString('th-TH')} น.`
          });

        await interaction.editReply({
          embeds: [updatedEmbed],
          components: []
        });
      }
      return;
    }

    // 🚨 TACTICAL DISPATCH ACKNOWLEDGMENT BUTTON (Multi-Tier Resilient)
    // ==========================================================
    if (interaction.isButton() && interaction.customId.startsWith('btn_dispatch_ack_')) {
      const logId = interaction.customId.replace('btn_dispatch_ack_', '');
      const user = interaction.user;
      const member = interaction.member;

      // Helper functions for dispatch cache
      const getDispatchCachePaths = () => [
        path.join(botRoot, '..', 'data', 'dispatch_logs_cache.json'),
        path.join(botRoot, '..', 'web', 'data', 'dispatch_logs_cache.json'),
        path.join(botRoot, 'data', 'dispatch_logs_cache.json'),
        path.join(process.cwd(), 'data', 'dispatch_logs_cache.json'),
        path.join(process.cwd(), 'web', 'data', 'dispatch_logs_cache.json')
      ];

      const readDispatchCache = (id) => {
        for (const p of getDispatchCachePaths()) {
          try {
            if (fs.existsSync(p)) {
              const list = JSON.parse(fs.readFileSync(p, 'utf8') || '[]');
              const found = list.find(item => item && item.id === id);
              if (found) return found;
            }
          } catch (e) {}
        }
        return null;
      };

      const saveDispatchCache = (record) => {
        if (!record || !record.id) return;
        const targetPath = getDispatchCachePaths()[0];
        try {
          const dir = path.dirname(targetPath);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          let list = [];
          if (fs.existsSync(targetPath)) {
            list = JSON.parse(fs.readFileSync(targetPath, 'utf8') || '[]');
          }
          const idx = list.findIndex(item => item && item.id === record.id);
          if (idx >= 0) {
            list[idx] = { ...list[idx], ...record };
          } else {
            list.unshift(record);
            if (list.length > 100) list = list.slice(0, 100);
          }
          fs.writeFileSync(targetPath, JSON.stringify(list, null, 2), 'utf8');
        } catch (e) {}
      };

      // 1. ตรวจสอบสิทธิ์ (ต้องมี ROLE_VERIFIED หรือเป็นสมาชิกในฐานข้อมูล)
      const hasVerifiedRole = (ROLE_IDS?.VERIFIED && member?.roles?.cache?.has(ROLE_IDS.VERIFIED)) ||
                              member?.permissions?.has(PermissionsBitField.Flags.Administrator);
      
      let memberRecord = null;
      try {
        const { data } = await supabase.from('members').select('id, duty_id, first_name, last_name, nickname, role, shift_role').eq('discord_id', user.id).maybeSingle();
        if (data) memberRecord = data;
      } catch (e) {}

      if (!hasVerifiedRole && !memberRecord) {
        await interaction.reply({
          content: '⛔ **ขออภัย:** เฉพาะสารวัตรนักเรียนที่ผ่านการยืนยันตัวตนแล้วเท่านั้นที่สามารถกดรับทราบภารกิจนี้ได้',
          ephemeral: true
        });
        return;
      }

      // 2. ดึงข้อมูลบันทึกคำสั่งการ: Layer 1 = Supabase, Layer 2 = Cache, Layer 3 = Recover จาก Discord Embed
      let logRecord = null;
      try {
        const { data, error } = await supabase.from('dispatch_logs').select('*').eq('id', logId).maybeSingle();
        if (!error && data) logRecord = data;
      } catch (e) {}

      if (!logRecord) {
        logRecord = readDispatchCache(logId);
      }

      const currentMsg = interaction.message;
      const currentEmbed = currentMsg && currentMsg.embeds && currentMsg.embeds[0] ? EmbedBuilder.from(currentMsg.embeds[0]) : null;

      // Layer 3 Fallback: หากตารางใน Supabase ยังไม่ถูกสร้างหรือยังไม่มีในแคช กู้คืนรายชื่อจาก Embed โดยตรง
      if (!logRecord && currentEmbed) {
        const fields = currentEmbed.data.fields || [];
        const ackField = fields.find(f => f.name && f.name.includes('รายชื่อผู้รับทราบภารกิจ'));
        const recoveredOfficers = [];
        if (ackField && ackField.value && !ackField.value.includes('ยังไม่มีผู้กดรับทราบภารกิจ')) {
          const lines = ackField.value.split('\n');
          for (const line of lines) {
            const match = line.match(/\*\*(.*?)\*\*/);
            if (match && match[1]) {
              recoveredOfficers.push({
                discord_id: null,
                name: match[1].trim(),
                role: 'OFFICER'
              });
            }
          }
        }

        // หากมีมากกว่า 10 คนและถูกย่อความ รักษาจำนวนรวมจากชื่อ Field
        const countMatch = ackField?.name ? ackField.name.match(/\((\d+)\s*นาย\)/) : null;
        const headerCount = countMatch ? parseInt(countMatch[1], 10) : recoveredOfficers.length;
        while (recoveredOfficers.length < headerCount) {
          recoveredOfficers.push({
            discord_id: null,
            name: `สารวัตรนักเรียน #${recoveredOfficers.length + 1}`,
            role: 'OFFICER'
          });
        }

        logRecord = {
          id: logId,
          fallback_from_embed: true,
          acknowledged_officers: recoveredOfficers
        };
      }

      if (!logRecord) {
        await interaction.reply({
          content: '⚠️ ไม่พบข้อมูลคำสั่งการนี้ในฐานข้อมูล (อาจถูกลบหรือหมดอายุแล้ว)',
          ephemeral: true
        });
        return;
      }

      // 3. ตรวจสอบว่าเคยกดรับทราบไปแล้วหรือไม่ (Idempotency ทั้ง discord_id และ name)
      const ackList = Array.isArray(logRecord.acknowledged_officers) ? [...logRecord.acknowledged_officers] : [];
      const officerDisplayName = member?.displayName || (memberRecord ? `${memberRecord.first_name} (${memberRecord.nickname || ''})`.trim() : (user.globalName || user.username));
      
      const alreadyAck = ackList.some(o => 
        (o.discord_id && o.discord_id === user.id) ||
        (o.name && (o.name === officerDisplayName || o.name === user.username || o.name === user.globalName))
      );

      if (alreadyAck) {
        await interaction.reply({
          content: 'ℹ️ **ท่านได้รับทราบภารกิจนี้ไปแล้ว** ขอขอบคุณสำหรับการปฏิบัติหน้าที่อย่างรวดเร็ว',
          ephemeral: true
        });
        return;
      }

      // 4. บันทึกข้อมูลผู้รับทราบใหม่
      const newEntry = {
        discord_id: user.id,
        name: officerDisplayName,
        role: memberRecord?.shift_role || memberRecord?.role || 'OFFICER',
        timestamp: new Date().toISOString()
      };
      ackList.push(newEntry);
      logRecord.acknowledged_officers = ackList;

      // พยายามซิงค์ไปยัง Supabase
      try {
        await supabase.from('dispatch_logs').update({ acknowledged_officers: ackList }).eq('id', logId);
      } catch (dbErr) {
        console.warn('[DISPATCH_ACK_DB_WARN]', dbErr.message);
      }

      // บันทึกลง Local Cache
      saveDispatchCache(logRecord);

      // 5. อัปเดต Discord Message (Embed และ Button Label)
      try {
        if (currentEmbed) {
          const previewList = ackList.slice(0, 10).map((o, idx) => {
            const timeStr = o.timestamp ? new Date(o.timestamp).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '';
            return `${idx + 1}. **${o.name}** ${timeStr ? `(${timeStr})` : ''}`.trim();
          });
          if (ackList.length > 10) {
            previewList.push(`*...และอีก ${ackList.length - 10} นาย*`);
          }

          const fields = [...currentEmbed.data.fields || []];
          const ackFieldIndex = fields.findIndex(f => f.name && f.name.includes('รายชื่อผู้รับทราบภารกิจ'));
          const newFieldName = `👥 รายชื่อผู้รับทราบภารกิจ (${ackList.length} นาย)`;
          const newFieldValue = previewList.length > 0 ? previewList.join('\n') : 'ยังไม่มีผู้กดรับทราบภารกิจ';

          if (ackFieldIndex !== -1) {
            fields[ackFieldIndex] = { name: newFieldName, value: newFieldValue, inline: false };
          } else {
            fields.push({ name: newFieldName, value: newFieldValue, inline: false });
          }
          currentEmbed.setFields(fields);

          const newRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId(`btn_dispatch_ack_${logId}`)
              .setLabel(`📌 รับทราบภารกิจ (${ackList.length} นาย)`)
              .setStyle(ButtonStyle.Primary)
          );

          await interaction.update({
            embeds: [currentEmbed],
            components: [newRow]
          });

          await interaction.followUp({
            content: `✅ **รับทราบภารกิจสำเร็จ:** บันทึกการรายงานตัวของท่าน (${officerDisplayName}) เรียบร้อยแล้ว`,
            ephemeral: true
          });
          return;
        }
      } catch (msgErr) {
        console.warn('[DISPATCH_ACK_UPDATE_ERR]', msgErr.message);
      }

      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({
          content: `✅ **รับทราบภารกิจสำเร็จ:** ขอบคุณสารวัตร ${officerDisplayName}`,
          ephemeral: true
        });
      }
      return;
    }

    // ==========================================================
    // 🗑️ KILLFILE BUTTON HANDLING (ล้างระบบของหาย เริ่มใหม่แต่ 0)
    // ==========================================================
    if (interaction.isButton() && interaction.customId === 'btn_killfile_cancel') {
      await interaction.update({
        content: '✅ **ยกเลิกการล้างข้อมูลระบบของหายแล้ว** ข้อมูลทุกรายการยังคงปลอดภัย 100%',
        embeds: [],
        components: []
      });
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_killfile_confirm') {
      const isAdmin = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                      interaction.guild?.ownerId === interaction.user.id;
      if (!isAdmin) {
        await interaction.reply({
          content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นในการสั่งการ KillFile',
          ephemeral: true
        });
        return;
      }

      await interaction.deferUpdate();

      const killResult = await executeKillFile(interaction.guild, interaction.user);

      const embedDone = new EmbedBuilder()
        .setTitle('🗑️ ล้างระบบของหายสำเร็จ (เริ่มใหม่แต่ 0)')
        .setDescription(
          `ศูนย์บัญชาการสารวัตรนักเรียน ได้ล้างข้อมูลระบบของหายทั้งหมดเรียบร้อยแล้ว:\n\n` +
          `• 📦 **สิ่งของที่ถูกลบ:** ${killResult.deletedItems} รายการ\n` +
          `• 📋 **คำร้องที่ถูกลบ:** ${killResult.deletedClaims} รายการ\n` +
          `• 🔄 **ห้อง 📦│แจ้งพบของหาย:** ติดตั้งแผงคู่มือใหม่เรียบร้อย (${killResult.resetChannels} ช่อง)\n\n` +
          `✨ *ระบบของหายพร้อมเริ่มรับแจ้งและส่งมอบของชิ้นใหม่จาก 0 เรียบร้อยแล้ว*`
        )
        .setColor('#2ECC71')
        .setFooter({ text: 'SARAWAT LOST & FOUND • KillFile Reset' })
        .setTimestamp();

      const btnRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('🌐 ตรวจสอบหน้าเว็บ (Web)')
          .setStyle(ButtonStyle.Link)
          .setURL(`${getWebDashboardUrl()}/lost-found`)
      );

      await interaction.editReply({
        content: '',
        embeds: [embedDone],
        components: [btnRow]
      });
      return;
    }

    // ==========================================================
    // 🚨 PURGE SYSTEM DATA BUTTON HANDLING (ลบข้อมูลระบบยกเว้นสมาชิก)
    // ==========================================================
    if (interaction.isButton() && interaction.customId === 'btn_purge_sys_cancel') {
      await interaction.update({
        content: '✅ **ยกเลิกการล้างข้อมูลระบบแล้ว** ข้อมูลทุกอย่างยังคงปลอดภัย 100%',
        embeds: [],
        components: []
      });
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_purge_sys_confirm') {
      const isAdmin = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                      interaction.guild?.ownerId === interaction.user.id;
      if (!isAdmin) {
        await interaction.reply({
          content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นในการสั่งการ Purge',
          ephemeral: true
        });
        return;
      }

      await interaction.deferUpdate();

      const purgeResult = await executePurgeSystemData(interaction.guild, interaction.user);

      const embedDone = new EmbedBuilder()
        .setTitle('🚨 ล้างข้อมูลระบบสำเร็จ (ข้อมูลสมาชิกปลอดภัย 100%)')
        .setDescription(
          `ศูนย์บัญชาการสารวัตรนักเรียน ได้ดำเนินการล้างข้อมูลปฏิบัติการทั้งหมดเรียบร้อยแล้ว:\n\n` +
          `• 📂 **คดีและเรื่องร้องเรียนที่ถูกลบ:** ${purgeResult.deletedCases} รายการ\n` +
          `• 📋 **คำขอออกตรวจและคำขอลาเวรที่ถูกลบ:** ${purgeResult.deletedLeaves} รายการ\n` +
          `• 📦 **สิ่งของในคลังของหายที่ถูกลบ:** ${purgeResult.deletedLostItems} รายการ\n` +
          `• 📑 **คำร้องขอรับของหายที่ถูกลบ:** ${purgeResult.deletedLostClaims} รายการ\n` +
          `• ⏱️ **ประวัติลงเวลาเวรที่ถูกลบ:** ${purgeResult.deletedAttendance} รายการ\n\n` +
          `🛡️ **ข้อมูลสมาชิก (members):** ปลอดภัยครบถ้วน ไม่มีการแก้ไขหรือลบใดๆ`
        )
        .setColor('#2ECC71')
        .setFooter({ text: 'SARAWAT OPERATIONAL PURGE • ดำเนินการสำเร็จ' })
        .setTimestamp();

      await interaction.editReply({
        content: '',
        embeds: [embedDone],
        components: []
      });
      return;
    }

    // ==========================================================
    // 🗑️ DATA MANAGER INTERACTIONS HANDLING (/data-manager)
    // ==========================================================
    if (interaction.isStringSelectMenu() && interaction.customId === 'select_data_manager_category') {
      const selectedKey = interaction.values[0];
      const cat = DATA_CATEGORIES[selectedKey];
      if (!cat) {
        await interaction.reply({ content: '⚠️ ไม่พบหมวดหมู่ที่เลือก', ephemeral: true });
        return;
      }

      await interaction.deferUpdate();
      const count = await getCategoryCount(selectedKey);
      const confirmEmbed = buildDataManagerConfirmEmbed(cat, count);
      const confirmButtons = buildDataManagerConfirmButtons(selectedKey);

      await interaction.editReply({ embeds: [confirmEmbed], components: [confirmButtons] });
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('btn_datamgr_confirm_')) {
      const isAdmin = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                      (ROLE_IDS.ADMIN && interaction.member?.roles.cache.has(ROLE_IDS.ADMIN)) ||
                      interaction.guild?.ownerId === interaction.user.id;
      if (!isAdmin) {
        await interaction.reply({
          content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นในการสั่งการลบข้อมูล',
          ephemeral: true
        });
        return;
      }

      const catKey = interaction.customId.replace('btn_datamgr_confirm_', '');
      await interaction.deferUpdate();

      try {
        const result = await executeDeleteCategory(catKey, interaction.guild, interaction.user);
        const doneEmbed = new EmbedBuilder()
          .setTitle('✅ ดำเนินการลบข้อมูลสำเร็จ')
          .setDescription(
            `ระบบได้ล้างข้อมูลเรียบร้อยแล้ว:\n\n` +
            `• 📂 **หมวดหมู่ที่ดำเนินการ:** ${result.category.title}\n` +
            `• 🗑️ **จำนวนที่ถูกลบถาวร:** \`${result.deletedCount}\` รายการ\n` +
            `• 🛡️ **สถานะระบบ:** ฐานข้อมูล Supabase และ Local Cache ถูกอัปเดตแล้ว\n\n` +
            `*(ข้อมูลสมาชิกและหมวดหมู่อื่นๆ ยังคงปลอดภัย 100%)*`
          )
          .setColor('#2ECC71')
          .setFooter({ text: 'SARAWAT DATA MANAGER • Success' })
          .setTimestamp();

        const doneRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('btn_datamgr_back')
            .setLabel('🔄 จัดการหมวดอื่นต่อ')
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId('btn_datamgr_close')
            .setLabel('❌ เสร็จสิ้น / ปิดหน้าต่าง')
            .setStyle(ButtonStyle.Secondary)
        );

        await interaction.editReply({ embeds: [doneEmbed], components: [doneRow] });
      } catch (err) {
        console.error('[DATA_MANAGER ERROR]:', err);
        await interaction.editReply({
          content: `⚠️ เกิดข้อผิดพลาดในการลบข้อมูล: ${err.message}`,
          embeds: [],
          components: [
            new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setCustomId('btn_datamgr_back')
                .setLabel('🔄 กลับหน้าหลัก')
                .setStyle(ButtonStyle.Secondary)
            )
          ]
        });
      }
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_datamgr_back') {
      const panelEmbed = buildDataManagerPanelEmbed();
      const components = buildDataManagerComponents();
      await interaction.update({ embeds: [panelEmbed], components });
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_datamgr_close') {
      await interaction.update({
        content: '🔒 **ปิดแผงจัดการข้อมูลเรียบร้อยแล้ว** คุณสามารถเรียกใช้ใหม่ได้เสมอด้วยคำสั่ง `/data-manager`',
        embeds: [],
        components: []
      });
      return;
    }

    // ==========================================================
    // 🚨 D-DAY SAFETY BUTTON & MODAL HANDLING
    // ==========================================================
    if (interaction.isButton() && interaction.customId === 'btn_dday_request_confirm') {
      const isAdmin = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                      interaction.guild?.ownerId === interaction.user.id;
      if (!isAdmin) {
        await interaction.reply({
          content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) หรือเจ้าของเซิร์ฟเวอร์เท่านั้นในการสั่งการ D-DAY',
          ephemeral: true
        });
        return;
      }

      const modal = new ModalBuilder()
        .setCustomId('modal_dday_confirm')
        .setTitle('🚨 ยืนยันคำสั่ง D-DAY (รีเซ็ตระบบ)');

      const input = new TextInputBuilder()
        .setCustomId('dday_confirm_code')
        .setLabel("พิมพ์ 'CONFIRM D-DAY' ด้วยตัวพิมพ์ใหญ่")
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('CONFIRM D-DAY')
        .setRequired(true)
        .setMaxLength(20);

      const row = new ActionRowBuilder().addComponents(input);
      modal.addComponents(row);
      await interaction.showModal(modal);
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_dday_cancel') {
      await interaction.update({
        content: '✅ **ยกเลิกปฏิบัติการ D-DAY เรียบร้อยแล้ว** ข้อมูลสารวัตรและบทบาทยังคงปลอดภัย 100%',
        embeds: [],
        components: []
      });
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === 'modal_dday_confirm') {
      const isAdmin = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                      interaction.guild?.ownerId === interaction.user.id;
      if (!isAdmin) {
        await interaction.reply({
          content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) หรือเจ้าของเซิร์ฟเวอร์เท่านั้น',
          ephemeral: true
        });
        return;
      }

      const code = interaction.fields.getTextInputValue('dday_confirm_code').trim();
      if (code !== 'CONFIRM D-DAY') {
        await interaction.reply({
          content: `❌ **รหัสยืนยันไม่ถูกต้อง!** (คุณพิมพ์: \`${code}\`)\n🛑 ระบบยกเลิกคำสั่ง D-DAY ทันที ข้อมูลทั้งหมดยังคงปลอดภัย`,
          ephemeral: true
        });
        return;
      }

      await interaction.deferReply({ ephemeral: false });

      const ddayResult = await executeDDay(interaction.guild, interaction.user);

      const embedDone = new EmbedBuilder()
        .setTitle('🚨 ปฏิบัติการ D-DAY: เสร็จสมบูรณ์')
        .setDescription(
          `ศูนย์บัญชาการสารวัตรนักเรียน โรงเรียนพระนารายณ์ ได้รีเซ็ตระบบทั้งหมดสู่จุดเริ่มต้น (0) สำเร็จลุล่วงแล้ว\n\n` +
          `• 🗑️ **ฐานข้อมูล:** ลบข้อมูลสารวัตร ${ddayResult.deletedMembers} นาย, คำขอลา ${ddayResult.deletedLeaves} รายการ, คดี ${ddayResult.deletedCases} เรื่อง\n` +
          `• 🔄 **รหัสเวร:** เริ่มต้นนับ 1 ใหม่ สำหรับการลงทะเบียนใหม่ (เช่น M1, T1, Th1, S1)\n` +
          `• 🛡️ **ยศ Discord:** ปลดบทบาทและล้างชื่อเล่นสมาชิกสารวัตรเดิม ${ddayResult.wipedMembers} นาย\n` +
          `• 🧹 **ช่องแชท:** ล้างข้อความและติดตั้งแผงระบบใหม่ใน ${ddayResult.resetChannels} ช่อง\n\n` +
          `📢 สารวัตรนักเรียนทุกท่านสามารถเริ่มลงทะเบียนใหม่ได้ทันทีที่ห้องยืนยันตัวตน`
        )
        .setColor('#2ECC71')
        .setFooter({ text: 'SARAWAT-PRANARAI OS • D-Day Reset' })
        .setTimestamp();

      await interaction.editReply({ embeds: [embedDone] });
      return;
    }

    // กำหนดภาคเรียนปัจจุบัน (เฉพาะประธานและแอดมิน)
    if (interaction.isButton() && interaction.customId === 'btn_set_semester') {
      const isLeader = interaction.member.permissions.has(PermissionsBitField.Flags.Administrator) ||
                       (ROLE_IDS.ADMIN && interaction.member.roles.cache.has(ROLE_IDS.ADMIN)) ||
                       interaction.member.roles.cache.has(ROLE_IDS.PRESIDENT) ||
                       interaction.member.roles.cache.has(ROLE_IDS.VICE_PRESIDENT);

      if (!isLeader) {
        await interaction.reply({
          content: '⛔ สงวนสิทธิ์เฉพาะ **ประธานสารวัตรนักเรียน** เท่านั้นในการกำหนดภาคเรียน',
          ephemeral: true
        });
        return;
      }

      const period = getAcademicPeriod();
      const modal = new ModalBuilder()
        .setCustomId('modal_set_semester')
        .setTitle('⚙️ ตั้งค่า ปีการศึกษา และ ไตรมาส');

      const yearInput = new TextInputBuilder()
        .setCustomId('input_academic_year')
        .setLabel('ปีการศึกษา (พ.ศ. เช่น 2569)')
        .setValue(String(period.academicYear))
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const quarterInput = new TextInputBuilder()
        .setCustomId('input_quarter')
        .setLabel('ไตรมาส (ระบุเลข 1, 2, 3 หรือ 4)')
        .setValue(String(period.quarter))
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const semInput = new TextInputBuilder()
        .setCustomId('input_semester')
        .setLabel('ชื่อภาคเรียน (เช่น ภาค 2 ปี 2569)')
        .setValue(period.semesterName)
        .setStyle(TextInputStyle.Short)
        .setRequired(false);

      modal.addComponents(
        new ActionRowBuilder().addComponents(yearInput),
        new ActionRowBuilder().addComponents(quarterInput),
        new ActionRowBuilder().addComponents(semInput)
      );
      await interaction.showModal(modal);
      return;
    }

    if (interaction.isButton() && interaction.customId === 'btn_reset_semester_auto') {
      const newPeriod = updateAcademicPeriod({ mode: 'auto' }, interaction.user.id);
      await interaction.reply({
        content: `✅ **คืนค่าตรวจจับอัตโนมัติตามปฏิทินเรียบร้อยแล้ว!**\n` +
                 `• 📅 **ไตรมาส:** ${newPeriod.quarterName}\n` +
                 `• 🎓 **ปีการศึกษา:** ${newPeriod.academicYear}\n` +
                 `• 🏫 **ภาคเรียน:** ${newPeriod.semesterName}`,
        ephemeral: true
      });
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === 'modal_set_semester') {
      const acadYear = interaction.fields.getTextInputValue('input_academic_year').trim();
      const quarter = interaction.fields.getTextInputValue('input_quarter').trim();
      const newSemester = interaction.fields.fields.has('input_semester')
        ? interaction.fields.getTextInputValue('input_semester').trim()
        : null;

      const newPeriod = updateAcademicPeriod({
        academicYear: parseInt(acadYear, 10) || 2569,
        quarter: parseInt(quarter, 10) || 1,
        semester: newSemester,
        mode: 'manual'
      }, interaction.user.id);

      await interaction.reply({
        content: `✅ **บันทึกปีการศึกษาและไตรมาสสำเร็จ!**\n` +
                 `• 📅 **ไตรมาส:** ${newPeriod.quarterName}\n` +
                 `• 🎓 **ปีการศึกษา:** ${newPeriod.academicYear}\n` +
                 `• 🏫 **ภาคเรียน:** ${newPeriod.semesterName}`,
        ephemeral: true
      });

      const chAnnounce = interaction.guild.channels.cache.find(c => c.name.includes('ประกาศและมอบหมายงาน'));
      const leaderRoom = interaction.guild.channels.cache.find(c => c.name.includes('ห้องประชุมหัวหน้า'));

      const announceEmbed = new EmbedBuilder()
        .setTitle('🎓 ประกาศ: กำหนดปีการศึกษาและไตรมาสปฏิบัติหน้าที่')
        .setDescription(
          `ประธานสารวัตรนักเรียน <@${interaction.user.id}> ได้กำหนดช่วงเวลาปฏิบัติหน้าที่ใหม่:\n\n` +
          `• 📅 **ไตรมาส:** **${newPeriod.quarterName}**\n` +
          `• 🎓 **ปีการศึกษา:** **${newPeriod.academicYear}**\n` +
          `• 🏫 **ภาคเรียน:** **${newPeriod.semesterName}**\n\n` +
          `*แบบตารางเช็คชื่อ A4 และระบบสแกนเช็คชื่อทั้งหมดจะอัปเดตเป็นช่วงเวลานี้อัตโนมัติ*`
        )
        .setColor('#F1C40F')
        .setTimestamp();

      if (chAnnounce) await chAnnounce.send({ embeds: [announceEmbed] }).catch(() => {});
      if (leaderRoom) await leaderRoom.send({ embeds: [announceEmbed] }).catch(() => {});
      return;
    }

    // 0. ตรวจสอบรูปภาพโปรไฟล์ตนเอง
    if (interaction.isButton() && interaction.customId === 'btn_check_my_photo') {
      await interaction.deferReply({ ephemeral: true });
      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('discord_id', interaction.user.id)
        .single();

      if (!member) {
        await interaction.editReply({
          content: '⚠️ ไม่พบข้อมูล: กรุณายืนยันตัวตนที่ห้อง **#🛡️│ยืนยันตัวตน** ก่อนนะครับ'
        });
        return;
      }

      if (!member.profile_image_url) {
        await interaction.editReply({
          content: `ℹ️ **${member.nickname} (${member.first_name} ${member.last_name})** ยังไม่ได้ส่งรูปโปรไฟล์ทำบัตร\nกรุณาแนบรูปหน้าตรงส่งเข้ามาในห้องนี้ได้เลย`
        });
        return;
      }

      const shiftLabel = getShiftLabel(member.duty_day);
      const dutyTag = member.duty_id ? `\`[${member.duty_id}]\`` : '`[รออนุมัติ]`';
      const statusText = member.status === 'ACTIVE' ? '✅ อนุมัติแล้ว' : '⏳ รออนุมัติ';

      const previewEmbed = new EmbedBuilder()
        .setTitle('📸 รูปทำบัตรของคุณ')
        .setDescription(
          `**${member.first_name} ${member.last_name} (${member.nickname})**\n` +
          `ม.${member.grade_class} #${member.student_no} • ${dutyTag} ${shiftLabel} • ${statusText}`
        )
        .setImage(member.profile_image_url)
        .setColor('#2ECC71');

      const cardUrl = `${getBaseUrl()}/card?id=${member.id}`;
      const cardRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('🪪 เปิดดูบัตรประจำตัว 3D')
          .setStyle(ButtonStyle.Link)
          .setURL(cardUrl)
      );

      await interaction.editReply({ embeds: [previewEmbed], components: [cardRow] });
      return;
    }

    // ==========================================================
    // 📸 PHOTO UPLOAD CHOICE: KEEP ORIGINAL OR REMOVE BACKGROUND
    // ==========================================================
    if (interaction.isButton() && (interaction.customId.startsWith('btn_photo_keep_orig_') || interaction.customId.startsWith('btn_photo_remove_bg_'))) {
      const isRemoveBg = interaction.customId.startsWith('btn_photo_remove_bg_');
      const memberId = isRemoveBg
        ? interaction.customId.replace('btn_photo_remove_bg_', '')
        : interaction.customId.replace('btn_photo_keep_orig_', '');

      const { data: member } = await supabase
        .from('members')
        .select('*')
        .eq('id', memberId)
        .maybeSingle();

      if (!member) {
        await interaction.reply({ content: '⚠️ ไม่พบข้อมูลสมาชิกในระบบ', ephemeral: true }).catch(() => {});
        return;
      }

      const isOwnerOrAdmin = interaction.user.id === member.discord_id ||
        interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator);

      if (!isOwnerOrAdmin) {
        await interaction.reply({
          content: '⚠️ เฉพาะเจ้าของรูปถ่ายหรือผู้ดูแลระบบเท่านั้นที่สามารถเลือกการจัดการรูปนี้ได้',
          ephemeral: true
        }).catch(() => {});
        return;
      }

      // Find the image URL from pending cache or fallback to message embed
      const pending = pendingPhotoUploads.get(member.id);
      const rawUrl = pending?.url || interaction.message?.embeds?.[0]?.image?.url || interaction.message?.embeds?.[0]?.thumbnail?.url;

      if (!rawUrl) {
        await interaction.reply({
          content: '⚠️ ไม่พบ URL รูปภาพ กรุณาส่งรูปเข้ามาใหม่อีกครั้งที่ห้องนี้ครับ',
          ephemeral: true
        }).catch(() => {});
        return;
      }

      const shiftLabel = getShiftLabel(member.duty_day);
      const dutyTag = member.duty_id ? `\`[${member.duty_id}]\`` : '`[รออนุมัติ]`';
      const cardUrl = `${getBaseUrl()}/card?id=${member.id}`;
      const cardRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('🪪 เปิดดูบัตรประจำตัวแนวตั้ง')
          .setStyle(ButtonStyle.Link)
          .setURL(cardUrl)
      );

      if (!isRemoveBg) {
        // Option 1: Keep Original Photo
        await interaction.deferUpdate();
        await supabase
          .from('members')
          .update({ profile_image_url: rawUrl, updated_at: new Date() })
          .eq('id', member.id);

        pendingPhotoUploads.delete(member.id);

        const successEmbed = new EmbedBuilder()
          .setTitle('📸 บันทึกรูปทำบัตรสำเร็จ (รูปต้นฉบับ)')
          .setDescription(
            `ชื่อ: **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
            `ชั้น: ม.${member.grade_class} #${member.student_no}\n` +
            `รหัสเวร: ${dutyTag} | เวร: ${shiftLabel}\n\n` +
            `✅ บันทึกรูปต้นฉบับเข้าสู่ระบบเรียบร้อยแล้ว`
          )
          .setImage(rawUrl)
          .setColor('#2ECC71');

        await interaction.editReply({
          content: `✅ <@${interaction.user.id}> บันทึกรูปโปรไฟล์ทำบัตรแบบต้นฉบับสำเร็จ`,
          embeds: [successEmbed],
          components: [cardRow]
        }).catch(() => {});
        return;
      } else {
        // ฟีเจอร์ตัดพื้นหลังถูกยกเลิกแล้ว -> บันทึกรูปต้นฉบับแทน
        await interaction.deferUpdate();
        await supabase
          .from('members')
          .update({ profile_image_url: rawUrl, updated_at: new Date() })
          .eq('id', member.id);

        pendingPhotoUploads.delete(member.id);

        const successEmbed = new EmbedBuilder()
          .setTitle('📸 บันทึกรูปทำบัตรสำเร็จ (รูปต้นฉบับ)')
          .setDescription(
            `ชื่อ: **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
            `ชั้น: ม.${member.grade_class} #${member.student_no}\n` +
            `รหัสเวร: ${dutyTag} | เวร: ${shiftLabel}\n\n` +
            `ℹ️ ระบบได้ยกเลิกฟีเจอร์ตัดพื้นหลัง AI และบันทึกเป็นรูปต้นฉบับเข้าสู่ระบบเรียบร้อยแล้ว`
          )
          .setImage(rawUrl)
          .setColor('#2ECC71');

        await interaction.editReply({
          content: `✅ <@${interaction.user.id}> บันทึกรูปโปรไฟล์ทำบัตรสำเร็จเรียบร้อย`,
          embeds: [successEmbed],
          components: [cardRow]
        }).catch(() => {});
        return;
      }
    }

  return UNHANDLED;
}

module.exports = { handleAttendanceDispatchAdmin };
