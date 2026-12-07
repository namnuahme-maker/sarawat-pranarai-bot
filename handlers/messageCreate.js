const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function registerMessageCreateHandler(ctx) {
  const { client, supabase, botRoot, uploadToGoogleDrive, logError, logWarn } = ctx;
  const {
    tempAttendanceSheets,
    pendingPhotoUploads,
    pendingPhotoConfirmations,
    activeServicePhotoSessions,
    pendingPromptMessages,
    pendingLostReports,
    pendingApprovalMessages
  } = ctx.maps;
  const {
    getUploadDir,
    getBaseUrl,
    getWebDashboardUrl,
    buildBotServiceAuthHeaders,
    getSettings,
    DAY_NAMES,
    getDayName,
    getShiftLabel,
    VERIFY_CHANNEL_ID,
    PHOTO_CHANNEL_ID,
    PHOTO_VAULT_CHANNEL_NAME,
    findChannel,
    sendVerifyPanel,
    sendPhotoPanel,
    sendAppointPanel,
    syncAllMemberRoles,
    refreshAllChannelsAndPanels,
    runSystemDiagnostics,
    getOrCreatePhotoVaultChannel,
    buildPrivateReviewCard,
    sendDailyDutyReminders,
    buildLostDraftEmbed,
    buildLostDraftButtons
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

client.on('messageCreate', async (message) => {
  // ตรวจจับการส่งไฟล์คลิป Bodycam หรือภาพถ่ายหลักฐานพร้อมระบุรหัสคดี (เช่น CASE-1234 หรือ INSP-1234 ในเธรด)
  if (message.attachments.size > 0 && !message.author.bot) {
    let match = message.content.match(/(CASE|INSP)-\d+/i);
    if (!match && message.channel.isThread && message.channel.isThread() && message.channel.name) {
      match = message.channel.name.match(/(CASE|INSP)-\d+/i);
    }
    if (match) {
      const caseId = match[0].toUpperCase();
      const urls = [];
      const driveLabels = [];

      for (const att of message.attachments.values()) {
        let finalUrl = att.url;
        let isGdrive = false;
        try {
          const res = await fetch(att.url);
          if (res.ok) {
            const arrayBuf = await res.arrayBuffer();
            const buf = Buffer.from(arrayBuf);
            const mime = att.contentType || (att.name.endsWith('.mp4') ? 'video/mp4' : (att.name.endsWith('.mov') ? 'video/quicktime' : (att.name.endsWith('.webm') ? 'video/webm' : (att.name.endsWith('.png') ? 'image/png' : 'image/jpeg'))));
            const safeName = `${caseId}_${Date.now()}_${att.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

            const gRes = await uploadToGoogleDrive(buf, safeName, {
              caseId,
              category: 'evidence',
              mimeType: mime,
              uploader: message.author.username
            });

            if (gRes && gRes.success && gRes.webViewLink) {
              finalUrl = gRes.webViewLink;
              isGdrive = true;
            }
          }
        } catch (uploadErr) {
          console.warn('[ATTACHMENT GDRIVE UPLOAD WARN]:', uploadErr.message);
        }
        urls.push(finalUrl);
        driveLabels.push(`${att.name}${isGdrive ? ' (Google Drive)' : ''}`);
      }

      const { data: c } = await supabase.from('cases').select('*').eq('case_id', caseId).maybeSingle();
      if (c) {
        const merged = [...(c.evidence_urls || []), ...urls];
        const isFirstPatrolPhoto = (c.status === 'PATROL_WAITING_PHOTO');

        const now = new Date();
        const timeStr = now.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
        const timelineLog = `• ${timeStr} น. - 📸 แนบไฟล์หลักฐานโดย ${message.author.username}: ${driveLabels.join(', ')}`;

        await supabase.from('cases').update({
          evidence_urls: merged,
          status: isFirstPatrolPhoto ? 'PATROL_WAITING_APPROVAL' : c.status,
          resolution_notes: (c.resolution_notes ? c.resolution_notes + '\n' : '') + timelineLog
        }).eq('case_id', caseId);

        if (isFirstPatrolPhoto) {
          // ดึงข้อมูลสารวัตรผู้ขออนุมัติ
          let requestingMember = null;
          if (c.assigned_officer_id) {
            const { data: m } = await supabase.from('members').select('*').eq('id', c.assigned_officer_id).maybeSingle();
            requestingMember = m;
          }
          if (!requestingMember) {
            const { data: m } = await supabase.from('members').select('*').eq('discord_id', message.author.id).order('updated_at', { ascending: false }).limit(1).maybeSingle();
            requestingMember = m;
          }

          // 🌟 ใช้รูปโปรไฟล์ที่ผู้ใช้งานส่งในช่องส่งรูปทำบัตรเป็นหลัก (profile_image_url)
          const profilePhoto = requestingMember?.profile_image_url || requestingMember?.photo_url || requestingMember?.profile_photo_url || message.author.displayAvatarURL({ dynamic: true, size: 512 });
          const officerDisplay = requestingMember
            ? `[${requestingMember.duty_id || 'สารวัตร'}] คุณ${requestingMember.nickname} (${requestingMember.first_name} ${requestingMember.last_name || ''})`
            : message.author.username;

          const periodMatch = c.description ? c.description.match(/ช่วงเวลา: (.*?)\n/) : null;
          const officersMatch = c.description ? c.description.match(/ผู้ร่วมตรวจ: (.*?)\n/) : null;
          const periodText = periodMatch ? periodMatch[1] : 'ตามเวร';
          const officersText = officersMatch ? officersMatch[1] : 'ปฏิบัติหน้าที่คนเดียว';

          // สร้างการ์ดขออนุมัติออกตรวจ
          const approvalEmbed = new EmbedBuilder()
            .setTitle(`🛡️ [คำขออนุมัติออกตรวจ] รหัสเคส: ${caseId}`)
            .setAuthor({ name: `สารวัตรผู้ขออนุมัติ: ${officerDisplay}`, iconURL: profilePhoto })
            .setThumbnail(profilePhoto)
            .setDescription(
              `### 📋 รายละเอียดการขอออกตรวจพื้นที่\n\n` +
              `👮 **สารวัตรผู้ขออนุมัติ:** ${officerDisplay} (<@${message.author.id}>)\n` +
              `📍 **จุดตรวจ:** **${c.location}**\n` +
              `⏰ **ช่วงเวลา:** **${periodText}**\n` +
              `👥 **ผู้ร่วมตรวจ:** ${officersText}\n` +
              `📸 **ภาพหลักฐานเข้าพื้นที่:** ได้รับแล้ว (${urls.length} ภาพ - แสดงด้านล่าง)\n\n` +
              `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
              `⏳ **สถานะ:** **รอการตรวจสอบและอนุมัติจากหัวหน้า**\n` +
              `*(ขอเชิญประธาน, รองประธาน หรือหัวหน้าเวร ตรวจสอบภาพและกดปุ่มอนุมัติด้านล่าง)*`
            )
            .setColor('#F1C40F')
            .setThumbnail(profilePhoto)
            .setImage(urls[0])
            .setFooter({ text: `PATROL APPROVAL REQUIRED • ${caseId}` })
            .setTimestamp();

          const approvalRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId(`btn_approve_insp_${caseId}`)
              .setLabel('อนุมัติ')
              .setStyle(ButtonStyle.Success)
              .setEmoji('✅'),
            new ButtonBuilder()
              .setCustomId(`btn_reject_insp_${caseId}`)
              .setLabel('ไม่อนุมัติ')
              .setStyle(ButtonStyle.Danger)
              .setEmoji('❌')
          );

          // 1. ส่งการ์ดขออนุมัติลงในห้องเคสเธรด
          const threadApprovalMsg = await message.channel.send({ embeds: [approvalEmbed], components: [approvalRow] }).catch(() => null);

          // 2. ส่งการ์ดแจ้งเตือนเข้าห้องประชุมหัวหน้า
          const chLeader = findChannel(message.guild, '👑│ห้องประชุมหัวหน้า') ||
                           findChannel(message.guild, 'ห้องประชุมหัวหน้า') ||
                           findChannel(message.guild, '👑│ผู้นำ-all-in-one');
          let leaderApprovalMsg = null;
          if (chLeader && chLeader.isTextBased()) {
            leaderApprovalMsg = await chLeader.send({
              content: `🚨 **แจ้งเตือนหัวหน้าทุกคน:** มีคำขออนุญาตออกตรวจพื้นที่ใหม่จาก <@${message.author.id}> (${officerDisplay})\n👉 โปรดตรวจสอบภาพหลักฐานและกดอนุมัติที่การ์ดด้านล่าง หรือในเธรด <#${message.channel.id}>`,
              embeds: [approvalEmbed],
              components: [approvalRow]
            }).catch(() => null);
          }

          pendingApprovalMessages.set(caseId, {
            threadChannelId: message.channel.id,
            threadMsgId: threadApprovalMsg?.id,
            leaderChannelId: chLeader?.id,
            leaderMsgId: leaderApprovalMsg?.id
          });
        } else {
          await message.react('📸').catch(() => {});
          await message.react('✅').catch(() => {});
          await message.reply({
            content: `📸 **บันทึกหลักฐาน (ภาพ/คลิป) เข้าเคส ${caseId} เรียบร้อยแล้ว!**\n` +
                     `• ไฟล์: ${driveLabels.join(', ')}\n` +
                     `• บันทึกลงใน **Google Drive** และซิงค์แสดงผลบน Web Dashboard แบบ Real-time เรียบร้อยครับ`
          }).catch(() => {});
        }
      }
    }
  }

  // ตรวจจับข้อความแจ้งเหตุจาก Google Form Webhook ในห้อง #🔔│แจ้งเหตุใหม่-google-form
  if (message.channel.id === (process.env.INCIDENT_CHANNEL_ID || '1567570890084843530')) {
    if (message.webhookId && message.embeds && message.embeds.length > 0) {
      const embed = message.embeds[0];
      const title = embed.title || '';
      const match = title.match(/CASE-\d+/);
      if (match) {
        const caseId = match[0];
        try {
          await message.react('🚨').catch(() => {});
          await message.react('⏳').catch(() => {});

          // Auto-sync into Supabase cases table if not exists (Failsafe guarantee)
          try {
            const { data: existing } = await supabase.from('cases').select('case_id').eq('case_id', caseId).maybeSingle();
            if (!existing) {
              let reporter = 'ไม่ประสงค์ออกนาม';
              let email = 'anonymous@pranarai.ac.th';
              let contact = '-';
              let details = 'ไม่มีรายละเอียด';
              const evidence = [];

              if (embed.fields) {
                embed.fields.forEach(f => {
                  if (f.name.includes('ผู้ส่ง')) reporter = f.value;
                  if (f.name.includes('อีเมล')) email = f.value;
                  if (f.name.includes('ติดต่อ')) contact = f.value;
                  if (f.name.includes('เรื่อง')) details = f.value;
                  if (f.name.includes('หลักฐาน')) {
                    const m = f.value.match(/https?:\/\/[^\s\)]+/);
                    if (m) evidence.push(m[0]);
                  }
                });
              }

              const isUrgent = title.includes('เหตุด่วน') || details.includes('บุหรี่') || details.includes('ยา') || details.includes('อาวุธ') || details.includes('ตีกัน');
              await supabase.from('cases').insert({
                case_id: caseId,
                reporter_email: email,
                reporter_name: reporter,
                incident_date_time: new Date().toISOString(),
                location: (contact && contact !== '-' && String(contact).trim() !== '') ? String(contact).trim() : 'ไม่ระบุ',
                category: isUrgent ? 'เหตุด่วนความปลอดภัย' : 'แจ้งเหตุทั่วไป',
                description: details,
                evidence_urls: evidence,
                status: 'PENDING'
              });
              console.log(`[INCIDENT AUTO-SYNC] Successfully synced ${caseId} to Supabase database`);
            }
          } catch (syncErr) {
            console.warn('[INCIDENT DB SYNC ERROR]', syncErr.message);
          }

          const thread = await message.startThread({
            name: `คดี [${caseId}] ติดตามและมอบหมายเวร`,
            autoArchiveDuration: 1440
          }).catch(() => null);

          if (thread) {
            const row = new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setCustomId(`btn_assign_case_${caseId}`)
                .setLabel('👮 มอบหมายเวร')
                .setStyle(ButtonStyle.Primary),
              new ButtonBuilder()
                .setCustomId(`btn_close_case_${caseId}`)
                .setLabel('📁 ปิดคดี')
                .setStyle(ButtonStyle.Success)
            );

            await thread.send({
              content: `👮 **ศูนย์ติดตามและประสานงานคดี \`[${caseId}]\`**\n` +
                       `กดปุ่มด้านล่างเพื่อมอบหมายเวรรับผิดชอบ หรือปิดคดีเมื่อดำเนินการเสร็จสิ้น`,
              components: [row]
            }).catch(() => {});
          }
        } catch (e) {
          console.warn('[INCIDENT AUTO-THREAD ERROR]', e.message);
        }
      }
    }
  }

  if (message.author.bot) return;

  // คำสั่งเช็คสถานะระบบ SARAWAT-BOT
  if (message.content === '!status' || message.content === '!sarawat') {
    const { count: memberCount } = await supabase.from('members').select('*', { count: 'exact', head: true });
    const { count: activeCount } = await supabase.from('members').select('*', { count: 'exact', head: true }).eq('status', 'ACTIVE');
    const { count: leaveCount } = await supabase.from('leave_requests').select('*', { count: 'exact', head: true });

    const statusEmbed = new EmbedBuilder()
      .setTitle('🛡️ สถานะระบบ SARAWAT-BOT | โรงเรียนพระนารายณ์')
      .setColor('#2ECC71')
      .addFields(
        { name: '🤖 บอทประจำการ', value: `${client.user.tag}`, inline: true },
        { name: '🌐 เซิร์ฟเวอร์', value: `${message.guild?.name || 'SARAWAT'}`, inline: true },
        { name: '⚡ ระบบฐานข้อมูล', value: '🟢 Supabase Online', inline: true },
        { name: '🎓 ภาคเรียนปัจจุบัน', value: `${getSettings().current_semester}`, inline: true },
        { name: '👥 สารวัตรทั้งหมด', value: `${memberCount || 0} คน`, inline: true },
        { name: '✅ ยืนยันตัวตนแล้ว', value: `${activeCount || 0} คน`, inline: true },
        { name: '📝 ประวัติการลา', value: `${leaveCount || 0} รายการ`, inline: true }
      )
      .setFooter({ text: 'SARAWAT-BOT Core API • โรงเรียนพระนารายณ์' })
      .setTimestamp();

    await message.reply({ embeds: [statusEmbed] });
    return;
  }

  // คำสั่งตรวจสอบภาคเรียนปัจจุบัน
  if (message.content === '!semester' || message.content === '!term') {
    const sem = getSettings().current_semester;
    await message.reply({
      content: `🎓 **ภาคเรียนปัจจุบัน:** ${sem} (กำหนดโดยประธานสารวัตรนักเรียน)`
    });
    return;
  }

  // คำสั่งล้างระบบของหาย: !killfile หรือ /KillFile (แบบข้อความ)
  if (message.content === '!killfile' || message.content === '/killfile' || message.content === '/KillFile') {
    const isAdmin = message.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                    message.guild?.ownerId === message.author.id;
    if (!isAdmin) {
      await message.reply('⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถใช้คำสั่งล้างระบบของหายได้');
      return;
    }

    const killEmbed = new EmbedBuilder()
      .setTitle('🗑️ ยืนยันการล้างข้อมูลระบบของหาย (KILLFILE RESET)')
      .setDescription(
        `⚠️ **คำเตือนความปลอดภัย (DESTRUCTIVE ACTION)**\n\n` +
        `คุณกำลังจะลบข้อมูลสิ่งของและคำร้องทั้งหมดในระบบของหาย **เริ่มใหม่แต่ 0**:\n\n` +
        `  • 📦 **สิ่งของที่บันทึกไว้ทั้งหมด** ในฐานข้อมูลและแคชจะถูกลบถาวร\n` +
        `  • 📋 **ประวัติคำร้องขอรับของคืน** จะถูกล้างทั้งหมด\n` +
        `  • 📸 **ภาพหลักฐานการส่งมอบ** ในเครื่องจะถูกเคลียร์\n` +
        `  • 🔄 **ห้อง 📦│แจ้งพบของหาย** จะถูกล้างข้อความเก่าและติดตั้งแผงคู่มือใหม่\n\n` +
        `*(ข้อมูลสารวัตรนักเรียน คดี และการลาเวรจะไม่ได้รับผลกระทบ)*\n\n` +
        `**หากแน่ใจ ให้กดปุ่มยืนยันด้านล่างเพื่อเริ่มกระบวนการ**`
      )
      .setColor('#E74C3C')
      .setFooter({ text: 'SARAWAT LOST & FOUND • KillFile Reset System' });

    const killRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('btn_killfile_confirm')
        .setLabel('🗑️ ยืนยันลบทั้งหมด (เริ่มใหม่แต่ 0)')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId('btn_killfile_cancel')
        .setLabel('❌ ยกเลิก')
        .setStyle(ButtonStyle.Secondary)
    );

    await message.reply({ embeds: [killEmbed], components: [killRow] });
    return;
  }

  // คำสั่งซิงค์ยศจาก Supabase สู่ Discord สำหรับทุกคน
  if (message.content === '!sync-roles' || message.content === '!sync') {
    if (!message.member?.permissions.has(PermissionsBitField.Flags.Administrator)) {
      await message.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น' });
      return;
    }

    const res = await syncAllMemberRoles(message.guild);
    if (!res.success) {
      await message.reply({ content: res.message });
    } else if (res.hasPermissionError) {
      await message.reply({
        content: `⚠️ ซิงค์สำเร็จ ${res.successCount} คน / ล้มเหลว ${res.failCount} คน\n` +
          `**สาเหตุ:** บอทไม่มีสิทธิ์แจกยศเนื่องจาก **ลำดับยศ SARAWAT-BOT อยู่ต่ำกว่ายศที่ต้องแจก**\n` +
          `👉 **วิธีแก้:** ไปที่ Server Settings > Roles > ลากยศ **SARAWAT-BOT** ขึ้นไปไว้ด้านบนสุด แล้วพิมพ์ \`!sync-roles\` ใหม่อีกครั้ง`
      });
    } else {
      await message.reply({
        content: `✅ ซิงค์ยศและชื่อเรียบร้อย: สำเร็จ ${res.successCount} คน`
      });
    }
    return;
  }

  // คำสั่ง D-DAY (Text Prefix Mode)
  if (message.content === '!d-day' || message.content === '!dday') {
    if (!message.member?.permissions.has(PermissionsBitField.Flags.Administrator) && message.guild?.ownerId !== message.author.id) {
      await message.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น' });
      return;
    }

    const ddayEmbed = new EmbedBuilder()
      .setTitle('🚨 ปฏิบัติการ D-DAY: รีเซ็ตระบบสารวัตรสู่จุดเริ่มต้น (0)')
      .setDescription(
        `⚠️ **คำเตือนความปลอดภัยขั้นสูงสุด (DESTRUCTIVE ACTION)**\n\n` +
        `คุณกำลังจะสั่งการล้างระบบสารวัตรนักเรียนทั้งหมด ข้อมูลต่อไปนี้จะถูกรีเซ็ตอย่างถาวร:\n\n` +
        `• 🗑️ **ฐานข้อมูล:** ลบข้อมูลสารวัตรทุกคนใน \`members\`, \`leave_requests\`, และ \`cases\`\n` +
        `• 🔄 **รหัสเวร:** เริ่มต้นนับ 1 ใหม่ (เช่น M1, T1, Th1, S1)\n` +
        `• 🛡️ **ยศ Discord:** ปลดบทบาทสารวัตรและรีเซ็ตชื่อเล่นของทุกคน\n` +
        `• 🧹 **ช่องแชท:** ล้างข้อความเก่าและติดตั้งแผงระบบใหม่ในทุกช่องแชท\n\n` +
        `**หากแน่ใจ ให้กดปุ่มสีแดงด้านล่างและกรอกรหัสยืนยันเพื่อเริ่มปฏิบัติการ**`
      )
      .setColor('#ED4245')
      .setFooter({ text: 'SARAWAT-PRANARAI OS • Security Gate' })
      .setTimestamp();

    const ddayRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('btn_dday_request_confirm')
        .setLabel('🚨 เริ่มต้นกระบวนการ D-DAY')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId('btn_dday_cancel')
        .setLabel('❌ ยกเลิก')
        .setStyle(ButtonStyle.Secondary)
    );

    await message.reply({ embeds: [ddayEmbed], components: [ddayRow] });
    return;
  }

  // 📦 ฟังก์ชันดักรับรูปถ่ายสิ่งของที่พบในห้อง #📦│แจ้งพบของหาย
  const isLostFoundChannel = message.channel && message.channel.name && message.channel.name.includes('ของหาย');
  if (isLostFoundChannel && !message.author.bot && message.attachments.size > 0) {
    const attachment = message.attachments.first();
    const isImage = (attachment.contentType && attachment.contentType.startsWith('image/')) ||
                    /\.(jpe?g|png|webp|gif|heic)$/i.test(attachment.name || attachment.url);
    if (isImage) {
      try {
        const reportId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const initialText = message.content.trim();

        const report = {
          reportId,
          userId: message.author.id,
          userName: message.member?.displayName || message.author.username,
          title: initialText || '',
          category: 'สิ่งของทั่วไป / อื่นๆ',
          locationFound: 'บริเวณโรงเรียน',
          characteristics: '',
          secretTraits: '',
          attachmentUrl: attachment.url,
          proxyUrl: attachment.proxyURL || attachment.url,
          attachmentName: attachment.name || 'lost_item.jpg',
          channelId: message.channel.id,
          messageId: message.id,
          promptMessageId: null,
          timestamp: Date.now()
        };

        const draftEmbed = buildLostDraftEmbed(report);
        const draftRow = buildLostDraftButtons(reportId);

        const promptReplyMsg = await message.reply({ embeds: [draftEmbed], components: [draftRow] });
        report.promptMessageId = promptReplyMsg.id;

        pendingLostReports.set(reportId, report);

        // ล้างข้อความร่างอัตโนมัติเมื่อหมดเวลา 10 นาที (หากไม่ได้บันทึก)
        setTimeout(async () => {
          if (pendingLostReports.has(reportId)) {
            pendingLostReports.delete(reportId);
            try {
              if (promptReplyMsg && promptReplyMsg.deletable) {
                await promptReplyMsg.delete().catch(() => {});
              }
            } catch (e) {}
          }
        }, 10 * 60 * 1000);

        return;
      } catch (err) {
        console.error('[LOST-FOUND ERROR]', err);
      }
    }
  }

  // 📦 ดักรับข้อความแชทเพื่ออัปเดตชื่อสิ่งของในการ์ดร่างที่รออยู่
  if (isLostFoundChannel && !message.author.bot && message.attachments.size === 0) {
    const text = message.content.trim();
    if (text) {
      let userReport = null;
      for (const rep of pendingLostReports.values()) {
        if (rep.userId === message.author.id && rep.channelId === message.channel.id) {
          userReport = rep;
          break;
        }
      }

      if (userReport && userReport.promptMessageId) {
        userReport.title = text;
        try {
          const promptMsg = await message.channel.messages.fetch(userReport.promptMessageId).catch(() => null);
          if (promptMsg) {
            const updatedEmbed = buildLostDraftEmbed(userReport, `✏️ *อัปเดตชื่อสิ่งของเป็น **"${text}"** ตามข้อความของคุณแล้ว!*`);
            await promptMsg.edit({ embeds: [updatedEmbed], components: [buildLostDraftButtons(userReport.reportId)] });
            await message.react('✅').catch(() => {});
          }
        } catch (e) {
          console.warn('[LOST-FOUND MSG UPDATE WARN]:', e.message);
        }
        return;
      }
    }
  }

  // ==========================================================
  // 🛎️ ระบบ Auto-Clean Guard และรับรูปถ่ายในห้องศูนย์บริการสารวัตร (# 🛎️│บริการสารวัตร)
  // ==========================================================
  const isServiceHubChannel = message.channel && message.channel.name && (
    message.channel.name.includes('บริการสารวัตร') ||
    (process.env.SERVICE_HUB_CHANNEL_ID && message.channel.id === process.env.SERVICE_HUB_CHANNEL_ID)
  );

  if (isServiceHubChannel && !message.author.bot) {
    const session = activeServicePhotoSessions.get(message.author.id) || await activeServicePhotoSessions.getOrRestore(message.author.id);
    const now = Date.now();

    // กรณีไม่มี Session หรือ Session หมดอายุเกิน 5 นาที
    if (!session || (now - session.timestamp > 5 * 60 * 1000)) {
      if (session) activeServicePhotoSessions.delete(message.author.id);
      await message.delete().catch(() => {});
      const warnMsg = await message.channel.send({
        content: `⚠️ <@${message.author.id}> ช่องนี้สงวนไว้สำหรับการกดทำรายการผ่านปุ่มบริการเท่านั้น (ระบบได้ลบข้อความของคุณอัตโนมัติ เพื่อรักษาความสะอาดของห้อง)`
      }).catch(() => null);
      if (warnMsg) setTimeout(() => warnMsg.delete().catch(() => {}), 5000);
      return;
    }

    // กรณีมี Session แต่ไม่ได้แนบไฟล์รูปภาพมา (เช่น พิมพ์แชทคุย)
    if (message.attachments.size === 0) {
      await message.delete().catch(() => {});
      const warnMsg = await message.channel.send({
        content: `⚠️ <@${message.author.id}> กรุณาแนบส่ง **ไฟล์รูปถ่ายหน้าตรง** เท่านั้นครับ (ระบบได้ลบข้อความตัวอักษรของคุณอัตโนมัติ)`
      }).catch(() => null);
      if (warnMsg) setTimeout(() => warnMsg.delete().catch(() => {}), 5000);
      return;
    }

    // มี Session และแนบไฟล์รูปภาพเข้ามา -> ตรวจสอบชนิดไฟล์
    const attachment = message.attachments.first();
    const isImage = (attachment.contentType && attachment.contentType.startsWith('image/')) ||
                    /\.(jpe?g|png|webp|gif|heic)$/i.test(attachment.name || attachment.url);
    if (!isImage) {
      await message.delete().catch(() => {});
      const warnMsg = await message.channel.send({
        content: `⚠️ <@${message.author.id}> ไฟล์ที่คุณส่งไม่ใช่ไฟล์รูปภาพ กรุณาส่งไฟล์รูปภาพ (JPG, PNG, WEBP) เท่านั้นครับ`
      }).catch(() => null);
      if (warnMsg) setTimeout(() => warnMsg.delete().catch(() => {}), 5000);
      return;
    }

    try {
      // 1. ดาวน์โหลดไฟล์รูปภาพเข้า Memory Buffer ก่อนลบข้อความ
      const imgRes = await fetch(attachment.url);
      if (!imgRes.ok) throw new Error(`ไม่สามารถดาวน์โหลดรูปภาพจาก Discord ได้ (Status ${imgRes.status})`);
      const imgBuffer = Buffer.from(await imgRes.arrayBuffer());

      // 2. ลบข้อความรูปภาพของผู้ใช้เพื่อความสะอาดห้อง
      await message.delete().catch(() => {});

      const member = session.member;
      const extMatch = (attachment.name || attachment.url).match(/\.(jpe?g|png|webp|gif|heic)/i);
      const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
      const safeDutyId = (member.duty_id || member.id || 'photo').replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `member_${safeDutyId}_${Date.now()}.${ext}`;

      // 3. บันทึกสำเนาลง Local Storage สำหรับ Web Server
      const uploadDir = path.join(botRoot, '..', 'web', 'public', 'uploads');
      try {
        if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
        fs.writeFileSync(path.join(uploadDir, filename), imgBuffer);
      } catch (fsErr) {
        console.warn('[SERVICE PHOTO] Local save notice:', fsErr.message);
      }

      // 4. อัปโหลดเข้าสู่ Supabase Storage (Bucket: sarawat-photos)
      let permanentUrl = null;
      try {
        const storagePath = `members/${filename}`;
        const { error: storageErr } = await supabase.storage
          .from('sarawat-photos')
          .upload(storagePath, imgBuffer, {
            contentType: attachment.contentType || (ext === 'png' ? 'image/png' : 'image/jpeg'),
            upsert: true
          });
        if (!storageErr) {
          const { data: { publicUrl } } = supabase.storage.from('sarawat-photos').getPublicUrl(storagePath);
          permanentUrl = publicUrl;
        }
      } catch (sErr) {}

      // 5. สำรองไฟล์เข้าห้องคลังรูปสำรองลับของบอท
      const vaultChannel = await getOrCreatePhotoVaultChannel(message.guild);
      let vaultAttachmentUrl = null;
      if (vaultChannel) {
        try {
          const vaultAttachment = new AttachmentBuilder(imgBuffer, { name: filename });
          const vaultEmbed = new EmbedBuilder()
            .setTitle('📸 สำรองรูปถ่ายทำบัตรประจำตัว (บริการปรับรูปสารวัตร)')
            .setDescription(
              `• สมาชิก: **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
              `• รหัสเวร: \`${member.duty_id || '-'}\` • บัญชี Discord: <@${message.author.id}>\n` +
              `• บันทึกเวลา: <t:${Math.floor(Date.now() / 1000)}:F>`
            )
            .setImage(`attachment://${filename}`)
            .setColor('#2ECC71');
          const vaultMsg = await vaultChannel.send({ embeds: [vaultEmbed], files: [vaultAttachment] });
          if (vaultMsg.attachments.size > 0) {
            vaultAttachmentUrl = vaultMsg.attachments.first().url;
          }
        } catch (vErr) {}
      }

      // 6. สำรองไฟล์ภาพเข้าสู่ Google Drive
      let gdriveFileId = null;
      let gdriveFileUrl = null;
      try {
        const gdriveRes = await uploadToGoogleDrive(imgBuffer, filename, {
          memberName: `${member.first_name || ''} ${member.last_name || ''}`.trim() || member.nickname,
          dutyId: member.duty_id || '-'
        });
        if (gdriveRes && gdriveRes.success) {
          gdriveFileId = gdriveRes.fileId;
          gdriveFileUrl = gdriveRes.webViewLink;
        }
      } catch (gdErr) {}

      const finalProfileUrl = permanentUrl || vaultAttachmentUrl || `/uploads/${filename}`;

      // 7. สร้าง Token ชั่วคราว (15 นาที) สำหรับเปิดเว็บเครื่องมือครอปรูป 1 นิ้ว (3:4)
      const cropToken = crypto.randomBytes(32).toString('hex');
      const tokenExpires = new Date(Date.now() + 15 * 60 * 1000);
      const cropUrl = `${getWebDashboardUrl()}/crop?token=${cropToken}`;

      // 8. แสดงการ์ดพรีวิวรูปภาพ พร้อม 2 ปุ่ม (ครอบรูป 1 นิ้ว / เปลี่ยนรูปใหม่)
      const isSpecial = member.duty_day && member.duty_day.endsWith('S');
      const weekday = member.duty_day ? baseDutyDay(member.duty_day) : 'M';
      const weekdayName = DAY_NAMES[weekday] || weekday;
      const shiftLabel = getShiftLabel(member.duty_day);

      const previewEmbed = new EmbedBuilder()
        .setTitle('📸 ตรวจสอบรูปถ่าย & ปรับเปลี่ยนบัตรประจำตัว 3D')
        .setDescription(
          `สวัสดีครับคุณ **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
          `บอทได้รับรูปถ่ายใหม่ของคุณเรียบร้อยแล้ว กรุณาเลือกดำเนินการ 1 ใน 2 ตัวเลือกด้านล่าง:\n\n` +
          `1️⃣ **[🔲 ปรับแต่ง/ครอบรูป (ขนาด 1 นิ้ว)]** — กดเพื่อเปิดหน้าเว็บจัดสัดส่วนใบหน้า 3:4 (ขนาด 1 นิ้ว) ให้พอดีกับกรอบบัตรประจำตัว 3D\n` +
          `2️⃣ **[🔄 เปลี่ยนรูปภาพใหม่]** — กดหากต้องการยกเลิกรูปนี้ และส่งรูปถ่ายหน้าตรงรูปใหม่อีกครั้ง`
        )
        .addFields(
          {
            name: '👤 ข้อมูลสารวัตร',
            value: `• ชื่อ-สกุล: **${member.first_name} ${member.last_name}**\n• ชื่อเล่น: **${member.nickname || '-'}**\n• รหัสเวร: \`[${member.duty_id || 'สารวัตร'}]\``,
            inline: true
          },
          {
            name: '🛡️ ข้อมูลเวรประจำวัน',
            value: `• วันประจำการ: **วัน${weekdayName} (${weekday})**\n• ผลัดเวร: **${shiftLabel}** ${isSpecial ? '⭐' : ''}`,
            inline: true
          },
          {
            name: '📸 สถานะและการอัปเดตบัตร',
            value: `💡 **เมื่อกดครอบรูปและกดยืนยันบนเว็บ บัตรประจำตัว 3D จะอัปเดตรูปใหม่ทันที!** พร้อมสำรองรูปเข้า Google Drive ของโรงเรียนอัตโนมัติ`,
            inline: false
          }
        )
        .setImage(finalProfileUrl.startsWith('http') ? finalProfileUrl : attachment.url)
        .setColor('#2ECC71')
        .setFooter({ text: 'ระบบบริการสารวัตร • โรงเรียนพระนารายณ์' })
        .setTimestamp();

      const photoActionRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('🔲 ปรับแต่ง/ครอบรูป (ขนาด 1 นิ้ว)')
          .setStyle(ButtonStyle.Link)
          .setURL(cropUrl),
        new ButtonBuilder()
          .setCustomId(`btn_reupload_photo_${member.id}`)
          .setLabel('🔄 เปลี่ยนรูปภาพใหม่')
          .setStyle(ButtonStyle.Danger)
      );

      const promptMsg = await message.channel.send({
        content: `📸 <@${message.author.id}> ได้รับรูปถ่ายใหม่ของคุณเรียบร้อยแล้ว! กรุณาเลือกดำเนินการด้านล่าง:`,
        embeds: [previewEmbed],
        components: [photoActionRow]
      });

      // บันทึก crop_tokens พร้อมแนบ discord_meta สำหรับ Realtime Update
      try {
        await supabase.from('crop_tokens').insert({
          token: cropToken,
          member_id: member.id,
          discord_id: message.author.id,
          source_image_url: `${finalProfileUrl.startsWith('http') ? finalProfileUrl : attachment.url}#discord_meta:${message.channel.id}:${promptMsg?.id || ''}`,
          expires_at: tokenExpires.toISOString()
        });
      } catch (tokenErr) {
        console.warn('[CROP TOKEN NOTICE]:', tokenErr.message);
      }

      // ลบ session ออกหลังจากรับรูปเรียบร้อย
      activeServicePhotoSessions.delete(message.author.id);

      // บันทึก pending สำหรับปุ่มเปลี่ยนรูป
      pendingPhotoConfirmations.set(member.id, {
        member,
        photoUrl: finalProfileUrl,
        filename: filename,
        userId: message.author.id,
        cropUrl: cropUrl,
        promptMsgId: promptMsg?.id,
        channelId: message.channel.id,
        isServiceUpdate: true,
        timestamp: Date.now()
      });
      return;
    } catch (err) {
      console.error('[SERVICE PHOTO PROCESS ERROR]:', err);
      const errNotice = await message.channel.send({
        content: `⚠️ <@${message.author.id}> เกิดข้อผิดพลาดในการประมวลผลรูปถ่าย: \`${err.message || 'ระบบขัดข้อง'}\` กรุณาลองใหม่อีกครั้งครับ`
      }).catch(() => null);
      if (errNotice) setTimeout(() => errNotice.delete().catch(() => {}), 15000);
      return;
    }
  }

  // ฟังก์ชันดักรับรูปโปรไฟล์ทำบัตรในห้อง #🛡️│ลงทะเบียนสารวัตรใหม่
  const isVaultChannel = message.channel && message.channel.name && (
    message.channel.name === PHOTO_VAULT_CHANNEL_NAME ||
    message.channel.name.includes('คลังเก็บรูปสำรอง')
  );
  if (isVaultChannel) return;

  const isRegistrationChannel = (VERIFY_CHANNEL_ID && message.channel.id === VERIFY_CHANNEL_ID) ||
    (PHOTO_CHANNEL_ID && message.channel.id === PHOTO_CHANNEL_ID) ||
    (message.channel.id === '1567570864835264542') ||
    (message.channel.id === '1567570866663989389') ||
    (message.channel && message.channel.name && (
      message.channel.name.includes('ลงทะเบียน') ||
      message.channel.name.includes('ยืนยันตัวตน') ||
      message.channel.name.includes('อัปโหลดรูป')
    ));

  if (isRegistrationChannel && !message.author.bot) {
    if (message.attachments.size > 0) {
      const attachment = message.attachments.first();
      const isImage = (attachment.contentType && attachment.contentType.startsWith('image/')) ||
                      /\.(jpe?g|png|webp|gif|heic)$/i.test(attachment.name || attachment.url);
      if (isImage) {
        try {
          const { data: member } = await supabase
            .from('members')
            .select('*')
            .eq('discord_id', message.author.id)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (!member) {
            const warnMsg = await message.channel.send({
              content: `⚠️ <@${message.author.id}> ยังไม่พบข้อมูลในระบบ: กรุณากดปุ่ม **"🛡️ เริ่มต้นลงทะเบียนสารวัตร"** ด้านบนเพื่อกรอกข้อมูลก่อนส่งรูปครับ`
            }).catch(() => null);
            if (warnMsg) setTimeout(() => warnMsg.delete().catch(() => {}), 10000);
            return;
          }

          // 1. ดาวน์โหลดไฟล์รูปภาพเข้าสู่ Memory Buffer ทันที ก่อนลบข้อความ เพื่อป้องกันลิงก์ Discord CDN 404/หมดอายุ
          const imgRes = await fetch(attachment.url);
          if (!imgRes.ok) throw new Error(`ไม่สามารถดาวน์โหลดรูปภาพจาก Discord ได้ (Status ${imgRes.status})`);
          const imgBuffer = Buffer.from(await imgRes.arrayBuffer());

          // 2. เมื่อดาวน์โหลดเข้า Memory สำเร็จแล้ว จึงลบข้อความรูปภาพของผู้ใช้เพื่อความเป็นส่วนตัวและรักษาความสะอาดห้อง
          await message.delete().catch(() => {});

          const extMatch = (attachment.name || attachment.url).match(/\.(jpe?g|png|webp|gif|heic)/i);
          const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
          const safeDutyId = (member.duty_id || member.id || 'photo').replace(/[^a-zA-Z0-9_-]/g, '_');
          const filename = `member_${safeDutyId}_${Date.now()}.${ext}`;

          // 3. บันทึกสำเนาลง Local Storage สำหรับ Web Server
          const uploadDir = path.join(botRoot, '..', 'web', 'public', 'uploads');
          try {
            if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
            fs.writeFileSync(path.join(uploadDir, filename), imgBuffer);
          } catch (fsErr) {
            console.warn('[PHOTO UPLOAD] Local save notice:', fsErr.message);
          }

          // 4. อัปโหลดเข้าสู่ Supabase Storage (Bucket: sarawat-photos) เพื่อให้ได้ Public CDN URL ถาวร ไม่หมดอายุ
          let permanentUrl = null;
          try {
            const storagePath = `members/${filename}`;
            const { error: storageErr } = await supabase.storage
              .from('sarawat-photos')
              .upload(storagePath, imgBuffer, {
                contentType: attachment.contentType || (ext === 'png' ? 'image/png' : 'image/jpeg'),
                upsert: true
              });

            if (!storageErr) {
              const { data: { publicUrl } } = supabase.storage.from('sarawat-photos').getPublicUrl(storagePath);
              permanentUrl = publicUrl;
            } else {
              console.warn('[SUPABASE STORAGE NOTICE]:', storageErr.message);
            }
          } catch (sErr) {
            console.warn('[SUPABASE STORAGE ERROR]:', sErr.message);
          }

          // 5. สำรองไฟล์เข้าห้องคลังรูปสำรองลับของบอท (#📸│คลังเก็บรูปสำรอง-bot)
          const vaultChannel = await getOrCreatePhotoVaultChannel(message.guild);
          let vaultAttachmentUrl = null;
          if (vaultChannel) {
            try {
              const vaultAttachment = new AttachmentBuilder(imgBuffer, { name: filename });
              const vaultEmbed = new EmbedBuilder()
                .setTitle('📸 สำรองรูปถ่ายทำบัตรประจำตัว (Vault Archive)')
                .setDescription(
                  `• สมาชิก: **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
                  `• รหัสเวร: \`${member.duty_id || 'รอดำเนินการ'}\` • ผลัดเวร: **${getShiftLabel(member.duty_day)}**\n` +
                  `• บัญชี Discord: <@${message.author.id}> (\`${message.author.id}\`)\n` +
                  `• ชั้น/เลขที่: ม.${member.grade_class || '-'} #${member.student_no || '-'}\n` +
                  `• บันทึกเวลา: <t:${Math.floor(Date.now() / 1000)}:F>`
                )
                .setImage(`attachment://${filename}`)
                .setColor('#3498DB');

              const vaultMsg = await vaultChannel.send({
                embeds: [vaultEmbed],
                files: [vaultAttachment]
              });
              if (vaultMsg.attachments.size > 0) {
                vaultAttachmentUrl = vaultMsg.attachments.first().url;
              }
            } catch (vErr) {
              console.error('[VAULT SEND ERROR]:', vErr.message);
            }
          }

          // 5.1 สำรองไฟล์ภาพเข้าสู่ Google Drive (Zero-dependency Service Account)
          let gdriveFileId = null;
          let gdriveFileUrl = null;
          try {
            const gdriveRes = await uploadToGoogleDrive(imgBuffer, filename, {
              memberName: `${member.first_name || ''} ${member.last_name || ''}`.trim() || member.nickname,
              dutyId: member.duty_id || '-'
            });
            if (gdriveRes && gdriveRes.success) {
              gdriveFileId = gdriveRes.fileId;
              gdriveFileUrl = gdriveRes.webViewLink;
            }
          } catch (gdErr) {
            console.warn('[GDRIVE BOT UPLOAD NOTICE]:', gdErr.message);
          }

          // 6. URL รูปภาพที่บันทึก
          const finalProfileUrl = permanentUrl || vaultAttachmentUrl || `/uploads/${filename}`;

          // หากเป็นสมาชิก ACTIVE อยู่แล้ว -> อัปเดตบัตรได้ทันที
          if (member.status === 'ACTIVE') {
            const updatePayload = { profile_image_url: finalProfileUrl, updated_at: new Date() };
            if (gdriveFileId) updatePayload.gdrive_file_id = gdriveFileId;
            if (gdriveFileUrl) updatePayload.gdrive_file_url = gdriveFileUrl;
            await supabase
              .from('members')
              .update(updatePayload)
              .eq('id', member.id);

            const shiftLabel = getShiftLabel(member.duty_day);
            const cardUrl = `${getBaseUrl()}/card?id=${member.id}`;
            const cardRow = new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setLabel('🪪 เปิดดูบัตรประจำตัว')
                .setStyle(ButtonStyle.Link)
                .setURL(cardUrl)
            );

            const successEmbed = new EmbedBuilder()
              .setTitle('📸 อัปเดตรูปถ่ายทำบัตรสำเร็จ')
              .setDescription(
                `สมาชิก: **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
                `ชั้น: ม.${member.grade_class} #${member.student_no} • รหัสเวร: \`[${member.duty_id || 'สารวัตร'}]\` • เวร: ${shiftLabel}\n\n` +
                `✅ บันทึกรูปถ่ายต้นฉบับเข้าคลังรูปและอัปเดตระบบทำบัตรสารวัตรเรียบร้อยแล้ว`
              )
              .setImage(finalProfileUrl.startsWith('http') ? finalProfileUrl : attachment.url)
              .setColor('#2ECC71');

            const successMsg = await message.channel.send({
              content: `👤 <@${message.author.id}> อัปเดตรูปถ่ายสำเร็จ:`,
              embeds: [successEmbed],
              components: [cardRow]
            }).catch(() => null);
            if (successMsg) setTimeout(() => successMsg.delete().catch(() => {}), 15000);
            return;
          }

          // สร้าง Token ชั่วคราว (อายุ 15 นาที) สำหรับเปิดเว็บเครื่องมือครอปรูป 1:1
          const cropToken = crypto.randomBytes(32).toString('hex');
          const tokenExpires = new Date(Date.now() + 15 * 60 * 1000);
          const cropUrl = `${getWebDashboardUrl()}/crop?token=${cropToken}`;

          // สร้าง Rich Embed พรีวิวรูปถ่าย พร้อมจัดหมวดหมู่ข้อมูลที่เข้าใจง่าย และแสดง 2 ปุ่มทันที (ครอบรูป / เปลี่ยนรูป)
          const isSpecial = member.duty_day && member.duty_day.endsWith('S');
          const weekday = member.duty_day ? baseDutyDay(member.duty_day) : 'M';
          const weekdayName = DAY_NAMES[weekday] || weekday;
          const shiftLabel = getShiftLabel(member.duty_day);

          const previewEmbed = new EmbedBuilder()
            .setTitle('🛡️ ตรวจสอบรูปถ่าย & ข้อมูลสารวัตรนักเรียน')
            .setDescription(
              `ยินดีต้อนรับคุณ **${member.first_name} ${member.last_name} (${member.nickname})**\n` +
              `ระบบบันทึกข้อมูลการลงทะเบียนของคุณเรียบร้อยแล้ว เหลือเพียงขั้นตอนการจัดสัดส่วนรูปถ่ายหน้าตรง:\n\n` +
              `👉 **กรุณาเลือกดำเนินการ 1 ใน 2 ตัวเลือกด้านล่าง:**\n` +
              `1️⃣ **[🔲 ปรับแต่ง/ครอบรูป (ขนาด 1 นิ้ว)]** — กดเพื่อเปิดหน้าเว็บจัดสัดส่วนใบหน้าและตัดรูป 3:4 (ขนาด 1 นิ้ว) ให้พอดีกับกรอบบัตรประจำตัว\n` +
              `2️⃣ **[🔄 เปลี่ยนรูปภาพใหม่]** — กดหากรูปนี้ไม่ชัดหรือไม่ถูกต้อง เพื่อส่งรูปถ่ายหน้าตรงรูปใหม่อีกครั้ง`
            )
            .addFields(
              {
                name: '👤 ข้อมูลส่วนตัวผู้สมัคร',
                value: `• ชื่อ-สกุล: **${member.first_name} ${member.last_name}**\n• ชื่อเล่น: **${member.nickname || '-'}**\n• ชั้น/ห้อง: **ม.${member.grade_class || '-'}** เลขที่ **#${member.student_no || '-'}**`,
                inline: true
              },
              {
                name: '🛡️ ข้อมูลการปฏิบัติหน้าที่',
                value: `• วันประจำการ: **วัน${weekdayName} (${weekday})**\n• ผลัดเวรสุทธิ: **${shiftLabel}** ${isSpecial ? '⭐' : ''}\n• เบอร์โทร: \`${member.phone_number || '-'}\``,
                inline: true
              },
              {
                name: '📸 สถานะรูปถ่ายและการดำเนินการต่อ',
                value: `⚠️ **รูปถ่ายต้นฉบับ (ยังไม่ได้ตัดแต่ง 1 นิ้ว)**\n` +
                       `• กดปุ่ม **"🔲 ปรับแต่ง/ครอบรูป (ขนาด 1 นิ้ว)"** ด้านล่างเพื่อเข้าสู่หน้าเว็บจัดรูป\n` +
                       `• เมื่อตัดรูปและกดยืนยันบนเว็บ ระบบจะสำรองรูปเข้า **Google Drive** และส่งคำขออนุมัติไปยังผู้บริหารทันที`,
                inline: false
              }
            )
            .setImage(finalProfileUrl.startsWith('http') ? finalProfileUrl : attachment.url)
            .setColor('#F59E0B')
            .setFooter({ text: 'ระบบลงทะเบียนสารวัตร • โรงเรียนพระนารายณ์' })
            .setTimestamp();

          const photoActionRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel('🔲 ปรับแต่ง/ครอบรูป (ขนาด 1 นิ้ว)')
              .setStyle(ButtonStyle.Link)
              .setURL(cropUrl),
            new ButtonBuilder()
              .setCustomId(`btn_reupload_photo_${member.id}`)
              .setLabel('🔄 เปลี่ยนรูปภาพใหม่')
              .setStyle(ButtonStyle.Danger)
          );

          const promptMsg = await message.channel.send({
            content: `📸 <@${message.author.id}> ได้รับรูปถ่ายสำหรับทำบัตรสารวัตรเรียบร้อยแล้ว! กรุณาเลือกดำเนินการด้านล่าง:`,
            embeds: [previewEmbed],
            components: [photoActionRow]
          });

          // บันทึก crop_tokens พร้อมแนบ metadata สำหรับ Realtime Discord Card Update
          try {
            await supabase.from('crop_tokens').insert({
              token: cropToken,
              member_id: member.id,
              discord_id: message.author.id,
              source_image_url: `${finalProfileUrl.startsWith('http') ? finalProfileUrl : attachment.url}#discord_meta:${message.channel.id}:${promptMsg?.id || ''}`,
              expires_at: tokenExpires.toISOString()
            });
          } catch (tokenErr) {
            console.warn('[CROP TOKEN NOTICE]:', tokenErr.message);
          }

          // บันทึกสถานะ pending สำหรับกรณีผู้ใช้กดเปลี่ยนรูป
          pendingPhotoConfirmations.set(member.id, {
            member,
            photoUrl: finalProfileUrl,
            filename: filename,
            userId: message.author.id,
            cropUrl: cropUrl,
            promptMsgId: promptMsg?.id,
            channelId: message.channel.id,
            timestamp: Date.now()
          });

          // ตั้งเวลาลบข้อความ Prompt หลัง 5 นาทีเพื่อรักษาความสะอาดห้อง
          if (promptMsg) {
            setTimeout(async () => {
              if (pendingPhotoConfirmations.has(member.id)) {
                await promptMsg.delete().catch(() => {});
              }
            }, 5 * 60 * 1000);
          }
          return;
        } catch (err) {
          logError('Photo Upload Processing Error', err, {
            authorId: message.author.id,
            authorTag: message.author.tag,
            channelId: message.channel.id
          });
          const errNotice = await message.channel.send({
            content: `⚠️ <@${message.author.id}> เกิดข้อผิดพลาดในการประมวลผลรูปถ่าย: \`${err.message || 'ระบบขัดข้อง'}\` กรุณาลองส่งใหม่อีกครั้งครับ`
          }).catch(() => null);
          if (errNotice) setTimeout(() => errNotice.delete().catch(() => {}), 15000);
        }
      }
    }
  }

  if (!message.member?.permissions.has(PermissionsBitField.Flags.Administrator)) return;

  if (message.content === '!setup-verify') {
    await sendVerifyPanel(message.channel);
    await message.delete().catch(() => {});
  }

  if (message.content === '!setup-leave') {
    const embed = new EmbedBuilder()
      .setTitle('📝 ระบบขอลาเวรปฏิบัติหน้าที่ | สารวัตรนักเรียน')
      .setDescription('สารวัตรนักเรียนที่มีความจำเป็นต้องลาเวร กรุณากดปุ่มด้านล่าง\n\nเมื่อส่งแล้ว ระบบจะ **ส่งข้อความแจ้งเตือนส่วนตัว (DM) ไปยังหัวหน้าและรองหัวหน้าเวรของคุณทันที**')
      .setColor('#E67E22');

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('btn_request_leave')
        .setLabel('📝 ขอลาเวรปฏิบัติหน้าที่')
        .setStyle(ButtonStyle.Danger)
    );

    await message.channel.send({ embeds: [embed], components: [row] });
    await message.delete().catch(() => {});
  }

  if (message.content === '!setup-inspector') {
    const embed = new EmbedBuilder()
      .setTitle('👥 แดชบอร์ดตรวจสอบข้อมูลสารวัตรนักเรียน')
      .setDescription('สงวนสิทธิ์เฉพาะ **ประธาน, รองประธาน, หัวหน้าเวร และรองหัวหน้าเวร**\nกดปุ่มเพื่อดูรายชื่อ Preview และเลือกดูข้อมูล/เบอร์โทรศัพท์/ประวัติการลา')
      .setColor('#9B59B6');

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('btn_inspect_roster')
        .setLabel('👥 ดูข้อมูลสมาชิกสารวัตรทั้งหมด')
        .setStyle(ButtonStyle.Secondary)
    );

    await message.channel.send({ embeds: [embed], components: [row] });
    await message.delete().catch(() => {});
  }

  if (message.content === '!setup-photo') {
    await sendPhotoPanel(message.channel);
    await message.delete().catch(() => {});
  }

  if (message.content === '!setup-appoint' || message.content === '!appoint') {
    await sendAppointPanel(message.channel);
    await message.delete().catch(() => {});
  }

  if (message.content === '!setup-all' || message.content === '!clean-restart' || message.content === '!refresh') {
    const guild = message.guild;
    const res = await refreshAllChannelsAndPanels(guild, { purge: true });
    await message.reply({
      content: `✅ เคลียร์ข้อความเก่าและติดตั้งแผงฟีเจอร์เวอร์ชันล่าสุดเรียบร้อยแล้วทั้งหมด ${res.count || 0} ช่อง!\n*(ข้อมูลสารวัตร คดี และยศทั้งหมดยังคงอยู่ครบถ้วน ไม่ใช่ D-Day)*`
    });
  }

  // 🧪 คำสั่งตรวจสอบและวินิจฉัยระบบทุกฟีเจอร์ของบอท
  if (message.content === '!test' || message.content === '!test-bot' || message.content === '!test-all' || message.content === '!test-features') {
    const report = await runSystemDiagnostics(message.guild);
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

    await message.reply({ embeds: [embed], components: [row] });
  }

  // 🔔 คำสั่งทดสอบส่งข้อความแจ้งเตือนเวรประจำวัน
  if (message.content === '!duty-reminder' || message.content === '!test-duty-reminder' || message.content === '!send-reminders') {
    const res = await sendDailyDutyReminders(message.guild, { dryRun: false });
    await message.reply({
      content: `🔔 ส่งข้อความแจ้งเตือนเวรประจำวันสำเร็จแล้ว: ${res.count || 0} นาย (เป้าหมาย: ${res.codes?.join(', ') || '-'})`
    });
  }
});
}

module.exports = { registerMessageCreateHandler };
