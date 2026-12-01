const fs = require('fs');
const path = require('path');

async function handleLostFoundInteractions(interaction, ctx) {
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

    if (interaction.isButton() && interaction.customId.startsWith('btn_lost_ai_')) {
      const reportId = interaction.customId.replace('btn_lost_ai_', '');
      const report = pendingLostReports.get(reportId);
      if (!report) {
        await interaction.reply({ content: '⚠️ รายการร่างนี้หมดอายุแล้ว กรุณาส่งรูปภาพใหม่อีกครั้งครับ', ephemeral: true });
        return;
      }
      if (report.userId !== interaction.user.id) {
        await interaction.reply({ content: '❌ สิทธิ์นี้เฉพาะผู้ที่ส่งรูปภาพเข้ามาเท่านั้นครับ', ephemeral: true });
        return;
      }

      await interaction.deferUpdate();

      // แสดงสถานะกำลังประมวลผล
      const loadingEmbed = buildLostDraftEmbed(report, '⏳ *กำลังส่งภาพให้ AI (Gemini Flash) สแกนวิเคราะห์ลักษณะเด่นและหมวดหมู่ (ใช้เพียง ~250 tokens)...*');
      await interaction.editReply({ embeds: [loadingEmbed], components: [buildLostDraftButtons(reportId)] }).catch(() => {});

      try {
        const imgRes = await fetch(report.attachmentUrl);
        if (!imgRes.ok) throw new Error('ไม่สามารถดาวน์โหลดรูปภาพจาก Discord เพื่อส่งให้ AI ได้');
        const buf = Buffer.from(await imgRes.arrayBuffer());

        const aiResult = await analyzeLostItemImage({
          imageBuffer: buf,
          mimeType: 'image/jpeg',
          userHint: report.title
        });

        if (aiResult.title) report.title = aiResult.title;
        if (aiResult.category) report.category = aiResult.category;
        if (aiResult.characteristics) report.characteristics = aiResult.characteristics;
        if (aiResult.secret_traits) report.secretTraits = aiResult.secret_traits;

        const successNote = `✨ **AI วิเคราะห์ข้อมูลสำเร็จแล้ว!** (จัดเข้าหมวด: \`${report.category}\`)\n*ตรวจสอบข้อมูล หากถูกต้องให้กด [✅ ยืนยันบันทึกคลัง] หรือกด [✏️ กรอก/แก้ไขข้อมูล] ได้เลย*`;
        const doneEmbed = buildLostDraftEmbed(report, successNote);
        await interaction.editReply({ embeds: [doneEmbed], components: [buildLostDraftButtons(reportId)] }).catch(() => {});
      } catch (aiErr) {
        console.error('[LOST AI ERROR]:', aiErr);
        const errNote = `⚠️ *AI วิเคราะห์ภาพไม่สำเร็จ: ${aiErr.message} (คุณสามารถกด [✏️ กรอก/แก้ไขข้อมูล] เพื่อระบุเองได้ครับ)*`;
        const errEmbed = buildLostDraftEmbed(report, errNote);
        await interaction.editReply({ embeds: [errEmbed], components: [buildLostDraftButtons(reportId)] }).catch(() => {});
      }
      return;
    }

    // 2. ✏️ เมื่อกดปุ่มกรอก/แก้ไขข้อมูลสิ่งของ
    if (interaction.isButton() && interaction.customId.startsWith('btn_lost_edit_')) {
      const reportId = interaction.customId.replace('btn_lost_edit_', '');
      const report = pendingLostReports.get(reportId);
      if (!report) {
        await interaction.reply({ content: '⚠️ รายการร่างนี้หมดอายุแล้ว กรุณาส่งรูปภาพใหม่อีกครั้งครับ', ephemeral: true });
        return;
      }
      if (report.userId !== interaction.user.id) {
        await interaction.reply({ content: '❌ สิทธิ์นี้เฉพาะผู้ที่ส่งรูปภาพเข้ามาเท่านั้นครับ', ephemeral: true });
        return;
      }

      const modal = new ModalBuilder()
        .setCustomId(`modal_lost_edit_${reportId}`)
        .setTitle('✏️ กรอก/แก้ไขรายละเอียดสิ่งของ');

      const titleInput = new TextInputBuilder()
        .setCustomId('input_edit_title')
        .setLabel('ชื่อสิ่งของ / หัวข้อ')
        .setValue(report.title || '')
        .setPlaceholder('เช่น หมวกแก๊ปสีดำ ลายปัก NY, กระเป๋าสตางค์หนัง')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const catInput = new TextInputBuilder()
        .setCustomId('input_edit_category')
        .setLabel('หมวดหมู่')
        .setValue(report.category || 'สิ่งของทั่วไป / อื่นๆ')
        .setPlaceholder('เช่น เครื่องแต่งกาย / หมวก, กระเป๋า, ไอที')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      const locInput = new TextInputBuilder()
        .setCustomId('input_edit_location')
        .setLabel('สถานที่พบ (ระบุให้ชัดเจน)')
        .setValue(report.locationFound || 'บริเวณโรงเรียน')
        .setPlaceholder('เช่น หน้าห้องสมุด, โดมกิจกรรม, โต๊ะม้าหิน')
        .setStyle(TextInputStyle.Short)
        .setRequired(false);

      const charInput = new TextInputBuilder()
        .setCustomId('input_edit_characteristics')
        .setLabel('ลักษณะเด่นภายนอก')
        .setValue(report.characteristics || '')
        .setPlaceholder('เช่น สีดำ สภาพดี มีรอยเปื้อนสีขาวเล็กน้อย')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false);

      const secretInput = new TextInputBuilder()
        .setCustomId('input_edit_secret')
        .setLabel('จุดสังเกตลับ (สำหรับถามพิสูจน์เจ้าของ)')
        .setValue(report.secretTraits || '')
        .setPlaceholder('เช่น มีชื่อเขียนอยู่ด้านในปีกหมวก, พวงกุญแจย่อย')
        .setStyle(TextInputStyle.Short)
        .setRequired(false);

      modal.addComponents(
        new ActionRowBuilder().addComponents(titleInput),
        new ActionRowBuilder().addComponents(catInput),
        new ActionRowBuilder().addComponents(locInput),
        new ActionRowBuilder().addComponents(charInput),
        new ActionRowBuilder().addComponents(secretInput)
      );

      await interaction.showModal(modal);
      return;
    }

    // 3. 📝 เมื่อส่งฟอร์ม Modal แก้ไขข้อมูลสิ่งของ
    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_lost_edit_')) {
      const reportId = interaction.customId.replace('modal_lost_edit_', '');
      const report = pendingLostReports.get(reportId);
      if (!report) {
        await interaction.reply({ content: '⚠️ รายการร่างนี้หมดอายุแล้ว', ephemeral: true });
        return;
      }

      report.title = interaction.fields.getTextInputValue('input_edit_title').trim();
      report.category = interaction.fields.getTextInputValue('input_edit_category').trim();
      report.locationFound = interaction.fields.getTextInputValue('input_edit_location')?.trim() || 'บริเวณโรงเรียน';
      report.characteristics = interaction.fields.getTextInputValue('input_edit_characteristics')?.trim() || '';
      report.secretTraits = interaction.fields.getTextInputValue('input_edit_secret')?.trim() || '';

      const updatedEmbed = buildLostDraftEmbed(report, '✏️ *แก้ไขข้อมูลเรียบร้อยแล้ว! ตรวจสอบแล้วกด [✅ ยืนยันบันทึกคลัง] ได้เลย*');
      await interaction.update({ embeds: [updatedEmbed], components: [buildLostDraftButtons(reportId)] });
      return;
    }

    // 4. ✅ เมื่อกดยืนยันบันทึกเข้าคลังของหาย
    if (interaction.isButton() && interaction.customId.startsWith('btn_lost_save_')) {
      const reportId = interaction.customId.replace('btn_lost_save_', '');
      const report = pendingLostReports.get(reportId);
      if (!report) {
        await interaction.reply({ content: '⚠️ รายการร่างนี้หมดอายุแล้ว กรุณาส่งรูปภาพใหม่อีกครั้งครับ', ephemeral: true });
        return;
      }
      if (report.userId !== interaction.user.id) {
        await interaction.reply({ content: '❌ สิทธิ์นี้เฉพาะผู้ที่ส่งรูปภาพเข้ามาเท่านั้นครับ', ephemeral: true });
        return;
      }

      if (!report.title || report.title.trim() === '') {
        await interaction.reply({ content: '⚠️ กรุณาระบุชื่อสิ่งของ หรือกดปุ่ม [✨ ให้ AI ช่วยวิเคราะห์] ก่อนกดยืนยันบันทึกครับ', ephemeral: true });
        return;
      }

      await finalizeAndSaveLostItem(report, interaction);
      return;
    }

    // 5. ❌ เมื่อกดยกเลิกรายการ
    if (interaction.isButton() && interaction.customId.startsWith('btn_lost_cancel_')) {
      const reportId = interaction.customId.replace('btn_lost_cancel_', '');
      const report = pendingLostReports.get(reportId);
      if (report && report.userId !== interaction.user.id) {
        await interaction.reply({ content: '❌ สิทธิ์นี้เฉพาะผู้ที่ส่งรูปภาพเข้ามาเท่านั้นครับ', ephemeral: true });
        return;
      }

      pendingLostReports.delete(reportId);
      await interaction.message.delete().catch(() => {});
      await interaction.reply({ content: '🗑️ ยกเลิกรายการแจ้งพบของหายเรียบร้อยแล้ว', ephemeral: true });
      return;
    }

    // 📦 (Legacy Fallback) เมื่อผู้ใช้เลือกหมวดหมู่สิ่งของที่พบ
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('select_lost_cat_')) {
      const reportId = interaction.customId.replace('select_lost_cat_', '');
      const report = pendingLostReports.get(reportId);
      if (!report) {
        await interaction.reply({ content: '⚠️ รายการนี้หมดอายุแล้ว กรุณาส่งรูปภาพใหม่อีกครั้งครับ', ephemeral: true });
        return;
      }
      if (report.userId !== interaction.user.id) {
        await interaction.reply({ content: '❌ สิทธิ์นี้เฉพาะผู้ที่ส่งรูปภาพเข้ามาเท่านั้นครับ', ephemeral: true });
        return;
      }

      const selectedCat = interaction.values[0];
      report.selectedCategory = selectedCat;
      if (interaction.message?.id) {
        report.promptMessageId = interaction.message.id;
      }

      if (selectedCat === '__NEW_CATEGORY__') {
        const modal = new ModalBuilder()
          .setCustomId(`modal_lost_item_${reportId}`)
          .setTitle('✨ เพิ่มหมวดหมู่ & บันทึกสิ่งของ');

        const catInput = new TextInputBuilder()
          .setCustomId('input_new_category')
          .setLabel('ชื่อหมวดหมู่ใหม่')
          .setPlaceholder('เช่น อุปกรณ์กีฬา, แว่นตา, ร่ม')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const titleInput = new TextInputBuilder()
          .setCustomId('input_item_title')
          .setLabel('ของที่พบคืออะไร (ชื่อสิ่งของ)')
          .setPlaceholder('เช่น แว่นตากรอบดำ Ray-Ban, ลูกบาสเกตบอล')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const locInput = new TextInputBuilder()
          .setCustomId('input_item_location')
          .setLabel('หายหรือพบที่ไหน (เว้นว่างได้)')
          .setPlaceholder('เช่น หน้าห้องสมุด, โดมกิจกรรม หรือเว้นว่างได้')
          .setStyle(TextInputStyle.Short)
          .setRequired(false);

        modal.addComponents(
          new ActionRowBuilder().addComponents(catInput),
          new ActionRowBuilder().addComponents(titleInput),
          new ActionRowBuilder().addComponents(locInput)
        );

        await interaction.showModal(modal);
      } else {
        const modal = new ModalBuilder()
          .setCustomId(`modal_lost_item_${reportId}`)
          .setTitle(`📦 ระบุรายละเอียด [${selectedCat.slice(0, 25)}]`);

        const titleInput = new TextInputBuilder()
          .setCustomId('input_item_title')
          .setLabel('ของที่พบคืออะไร (ชื่อสิ่งของ)')
          .setPlaceholder('เช่น กระเป๋าสตางค์หนัง Tough, หูฟัง AirPods Pro 2')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);

        const locInput = new TextInputBuilder()
          .setCustomId('input_item_location')
          .setLabel('หายหรือพบที่ไหน (เว้นว่างได้)')
          .setPlaceholder('เช่น โต๊ะม้าหินอ่อนหน้าอาคาร 3 หรือเว้นว่างได้')
          .setStyle(TextInputStyle.Short)
          .setRequired(false);

        modal.addComponents(
          new ActionRowBuilder().addComponents(titleInput),
          new ActionRowBuilder().addComponents(locInput)
        );

        await interaction.showModal(modal);
      }
      return;
    }

    // 📦 เมื่อผู้ใช้ส่งฟอร์มข้อมูลสิ่งของที่พบ
    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_lost_item_')) {
      await interaction.deferReply();
      const reportId = interaction.customId.replace('modal_lost_item_', '');
      const report = pendingLostReports.get(reportId);
      if (!report) {
        await interaction.editReply({ content: '⚠️ ข้อมูลการแจ้งหมดอายุ กรุณาส่งรูปใหม่อีกครั้งครับ' });
        return;
      }

      let category = report.selectedCategory;
      if (category === '__NEW_CATEGORY__') {
        category = interaction.fields.getTextInputValue('input_new_category').trim();
        try {
          await supabase.from('lost_categories').insert({
            name: category,
            code: `CAT-${Date.now().toString(36).toUpperCase()}`,
            icon: '📦'
          });
        } catch (e) {}
      }

      const itemTitle = interaction.fields.getTextInputValue('input_item_title').trim();
      let locationFound = '-';
      try {
        const loc = interaction.fields.getTextInputValue('input_item_location')?.trim();
        if (loc) locationFound = loc;
      } catch (e) {}

      let finderName = interaction.member?.displayName || interaction.user.username;
      let finderDutyId = '-';
      let finderAvatar = interaction.user.displayAvatarURL();

      try {
        const { data: member } = await supabase
          .from('members')
          .select('*')
          .eq('discord_id', interaction.user.id)
          .maybeSingle();

        if (member) {
          const fn = member.full_name || `${member.first_name || ''} ${member.last_name || ''}`.trim();
          finderName = member.nickname ? `${fn} (${member.nickname})` : fn;
          finderDutyId = member.duty_id || '-';
          if (member.photo_url) finderAvatar = member.photo_url;
        }
      } catch (e) {}

      const now = new Date();
      const timeStr = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.';
      const dateStr = now.toISOString().slice(0, 10);
      const itemCode = `LF-${now.getFullYear()}-${String(Date.now()).slice(-4)}`;

      let finalImageUrl = report.attachmentUrl;
      let gdriveFileId = null;
      let gdriveUrl = null;

      // จัดเก็บรูปถ่ายอย่างถาวร (Supabase Storage ถาวร 1-2+ ปี + Google Drive 03_สิ่งของที่พบเจอ)
      if (report.attachmentUrl && report.attachmentUrl.startsWith('http')) {
        try {
          const imgRes = await fetch(report.attachmentUrl);
          if (imgRes.ok) {
            const buf = Buffer.from(await imgRes.arrayBuffer());
            const filename = `${itemCode}.jpg`;

            // 1. จัดเก็บลง Supabase Storage sarawat-photos ถาวร (ไม่หมดอายุเหมือน Discord CDN)
            try {
              const storagePath = `lost-items/${filename}`;
              const { error: sErr } = await supabase.storage
                .from('sarawat-photos')
                .upload(storagePath, buf, { contentType: 'image/jpeg', upsert: true });
              if (!sErr) {
                const { data: pubData } = supabase.storage.from('sarawat-photos').getPublicUrl(storagePath);
                if (pubData && pubData.publicUrl) {
                  finalImageUrl = pubData.publicUrl;
                  console.log(`[LOST ITEM STORAGE] ✅ จัดเก็บถาวรใน Supabase: ${finalImageUrl}`);
                }
              }
            } catch (sErr) {
              console.warn('[LOST ITEM STORAGE WARN]:', sErr.message);
            }

            // 2. สำรองข้อมูลเข้า Google Drive โฟลเดอร์ 03_สิ่งของที่พบเจอ (1que123Zlr8ewcC5KD4Gx5DLZSbyJeapQ)
            try {
              const gRes = await uploadToGoogleDrive(buf, filename, {
                category: 'lost_found',
                folderId: process.env.GDRIVE_LOST_FOLDER_ID || '1que123Zlr8ewcC5KD4Gx5DLZSbyJeapQ',
                itemCode: itemCode,
                title: itemTitle,
                description: `สิ่งของที่พบเจอ: ${itemTitle} (${itemCode}) สถานที่พบ: ${locationFound}`
              });
              if (gRes && gRes.success && gRes.fileId) {
                gdriveFileId = gRes.fileId;
                gdriveUrl = gRes.webViewLink || `https://drive.google.com/file/d/${gRes.fileId}/view`;
                finalImageUrl = `/api/drive-proxy/${gRes.fileId}`;
                console.log(`[LOST ITEM GDRIVE] ✅ สำรองเข้า Google Drive สำเร็จ: ${gRes.fileId}`);
              }
            } catch (gErr) {
              console.warn('[LOST ITEM GDRIVE WARN]:', gErr.message);
            }
          }
        } catch (fetchErr) {
          console.warn('[LOST ITEM ATTACHMENT FETCH WARN]:', fetchErr.message);
        }
      }

      const newItem = {
        item_code: itemCode,
        title: itemTitle,
        category: category,
        characteristics: itemTitle,
        location_found: locationFound,
        found_date: dateStr,
        found_time: timeStr,
        status: 'WAITING_OWNER',
        storage_location: 'ห้องสารวัตรนักเรียน',
        image_url: finalImageUrl,
        gdrive_file_id: gdriveFileId,
        gdrive_url: gdriveUrl,
        finder_name: finderName,
        finder_duty_id: finderDutyId,
        finder_avatar_url: finderAvatar,
        created_at: now.toISOString(),
        updated_at: now.toISOString()
      };

      // 1. ซิงค์ลง Supabase Database (หากสร้างตารางไว้แล้ว)
      try {
        const dbItem = { ...newItem };
        delete dbItem.gdrive_file_id;
        delete dbItem.gdrive_url;
        if (dbItem.id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dbItem.id)) {
          delete dbItem.id;
        }
        const { error: sbErr } = await supabase.from('lost_items').insert(dbItem);
        if (sbErr) {
          console.error('[SUPABASE INSERT LOST ITEM ERROR]:', sbErr.message || sbErr);
        } else {
          console.log(`[SUPABASE INSERT LOST ITEM SUCCESS]: ${itemCode}`);
        }
      } catch (e) {
        console.error('[SUPABASE INSERT LOST ITEM ERROR]:', e?.message || e);
      }

      // 2. ซิงค์ยิงตรงเข้า Web Dashboard API ผ่าน HTTP POST (ทั้ง Render & Localhost)
      const webTargets = [
        getWebDashboardUrl(),
        'https://sarawat-promax.onrender.com',
        'http://localhost:10001'
      ];
      const uniqueTargets = [...new Set(webTargets.filter(Boolean))];

      for (const targetUrl of uniqueTargets) {
        try {
          const controller = new AbortController();
          const tId = setTimeout(() => controller.abort(), 3500);
          await fetch(`${targetUrl.replace(/\/$/, '')}/api/lost-found/items`, {
            method: 'POST',
            headers: buildBotServiceAuthHeaders(),
            body: JSON.stringify(newItem),
            signal: controller.signal
          });
          clearTimeout(tId);
        } catch (postErr) {
          // ไม่ขัดจังหวะกรณี target ไหนออฟไลน์
        }
      }

      // 3. ซิงค์ลงแคชไฟล์ Local (กรณีรันบนโฮสต์ที่มีโฟลเดอร์ web/data)
      try {
        const cacheTargets = [
          path.join(botRoot, '..', 'data', 'lost_found_db.json'),
          path.join(botRoot, '..', 'web', 'lost_items_cache.json'),
          path.join(botRoot, 'lost_items_cache.json')
        ];
        for (const cp of cacheTargets) {
          try {
            if (fs.existsSync(path.dirname(cp))) {
              let parsed = null;
              if (fs.existsSync(cp)) {
                parsed = JSON.parse(fs.readFileSync(cp, 'utf8') || 'null');
              }
              if (Array.isArray(parsed)) {
                parsed.unshift({ id: `lf-${Date.now()}`, ...newItem });
                fs.writeFileSync(cp, JSON.stringify(parsed, null, 2), 'utf8');
              } else if (parsed && typeof parsed === 'object') {
                parsed.items = parsed.items || [];
                parsed.items.unshift({ id: `lf-${Date.now()}`, ...newItem });
                fs.writeFileSync(cp, JSON.stringify(parsed, null, 2), 'utf8');
              }
            }
          } catch (e) {}
        }
      } catch (e) {}

      pendingLostReports.delete(reportId);

      // ลบข้อความตัวเลือกหมวดหมู่ (Prompt Message) ทันทีเมื่อทำรายการเสร็จสิ้น
      try {
        if (report.promptMessageId) {
          const ch = interaction.channel || (client.channels ? await client.channels.fetch(report.channelId).catch(() => null) : null);
          if (ch) {
            const promptMsg = await ch.messages.fetch(report.promptMessageId).catch(() => null);
            if (promptMsg && promptMsg.deletable) {
              await promptMsg.delete().catch(() => {});
            }
          }
        }
      } catch (delErr) {
        console.error('[DELETE PROMPT MESSAGE ERROR]:', delErr?.message || delErr);
      }

      const gdriveLine = gdriveFileId
        ? `📁 **Google Drive:** [ดูไฟล์ในไดรฟ์](https://drive.google.com/file/d/${gdriveFileId}/view) • [โฟลเดอร์ 03_สิ่งของที่พบเจอ](https://drive.google.com/drive/folders/1que123Zlr8ewcC5KD4Gx5DLZSbyJeapQ)\n`
        : `📁 **Google Drive:** [โฟลเดอร์ 03_สิ่งของที่พบเจอ](https://drive.google.com/drive/folders/1que123Zlr8ewcC5KD4Gx5DLZSbyJeapQ)\n`;

      const successEmbed = new EmbedBuilder()
        .setTitle(`📦 บันทึกข้อมูลของหายสำเร็จ! [${itemCode}]`)
        .setDescription(
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `🏷️ **สิ่งของ:** ${itemTitle}\n` +
          `📂 **หมวดหมู่:** ${category}\n` +
          `📍 **สถานที่พบ:** ${locationFound}\n` +
          `📅 **วันเวลา:** ${dateStr} (${timeStr})\n` +
          `🛡️ **ผู้บันทึก:** ${finderName} \`[${finderDutyId}]\`\n` +
          gdriveLine +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
          `*🌐 บันทึกเข้า Google Drive และซิงค์ขึ้นศูนย์บัญชาการสารวัตรบนหน้าเว็บแล้ว*`
        )
        .setImage(report.attachmentUrl)
        .setThumbnail(finderAvatar)
        .setColor('#2ECC71')
        .setFooter({ text: 'SARAWAT LOST & FOUND • โรงเรียนพระนารายณ์' })
        .setTimestamp();

      const btnRowComponents = [
        new ButtonBuilder()
          .setLabel('🌐 เปิดดูบนหน้าเว็บ (Web)')
          .setStyle(ButtonStyle.Link)
          .setURL(`${getWebDashboardUrl()}/lost-found`)
      ];

      if (gdriveUrl || gdriveFileId) {
        btnRowComponents.push(
          new ButtonBuilder()
            .setLabel('📁 เปิดใน Google Drive')
            .setStyle(ButtonStyle.Link)
            .setURL(gdriveUrl || `https://drive.google.com/file/d/${gdriveFileId}/view`)
        );
      } else {
        btnRowComponents.push(
          new ButtonBuilder()
            .setLabel('📁 โฟลเดอร์ของหาย Drive')
            .setStyle(ButtonStyle.Link)
            .setURL('https://drive.google.com/drive/folders/1que123Zlr8ewcC5KD4Gx5DLZSbyJeapQ')
        );
      }

      const btnRow = new ActionRowBuilder().addComponents(btnRowComponents);

      await interaction.editReply({ embeds: [successEmbed], components: [btnRow] });
      return;
    }

  return UNHANDLED;
}

module.exports = { handleLostFoundInteractions };
