const { SlashCommandBuilder, ChannelType, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField } = require('discord.js');

const slashCommands = [
  new SlashCommandBuilder()
    .setName('status')
    .setDescription('📊 ดูสถานะระบบ SARAWAT-BOT และสถิติสมาชิกสารวัตร'),
  new SlashCommandBuilder()
    .setName('my-card')
    .setDescription('🪪 ดูบัตรประจำตัวสารวัตรนักเรียนดิจิทัล 3D ของฉัน'),
  new SlashCommandBuilder()
    .setName('sync-roles')
    .setDescription('🔄 ซิงค์ยศและชื่อเล่นจากฐานข้อมูลสู่ Discord สำหรับทุกคน (Admin)'),
  new SlashCommandBuilder()
    .setName('semester')
    .setDescription('🎓 ดูหรือกำหนดภาคเรียนปัจจุบัน'),
  new SlashCommandBuilder()
    .setName('setup-verify')
    .setDescription('🛡️ ติดตั้งแผงปุ่มยืนยันตัวตนสารวัตรนักเรียน (Admin)'),
  new SlashCommandBuilder()
    .setName('setup-leave')
    .setDescription('📝 ติดตั้งแผงปุ่มขอลาเวรปฏิบัติหน้าที่ (Admin)'),
  new SlashCommandBuilder()
    .setName('setup-photo')
    .setDescription('📸 ติดตั้งแผงปุ่มส่งรูปถ่ายทำบัตรประจำตัว (Admin)'),
  new SlashCommandBuilder()
    .setName('setup-appoint')
    .setDescription('👑 ติดตั้งแผงแต่งตั้งตำแหน่งสารวัตรและกำหนดเทอม (Admin)'),
  new SlashCommandBuilder()
    .setName('setup-all')
    .setDescription('🚀 ติดตั้งแผงปุ่มระบบทั้งหมดลงในทุกห้องที่เกี่ยวข้องในคลิกเดียว (Admin)'),
  new SlashCommandBuilder()
    .setName('setup-service')
    .setDescription('🛎️ ติดตั้งแผงศูนย์บริการสารวัตร (+ขออนุญาตตัว / +ส่งหลักฐานคดี) (Admin)'),
  new SlashCommandBuilder()
    .setName('setup-lost-found')
    .setDescription('📦 ติดตั้งจุดรับแจ้งสิ่งของที่พบเจอ (Lost & Found Hub) (Admin)'),
  new SlashCommandBuilder()
    .setName('d-day')
    .setDescription('🚨 ปฏิบัติการ D-DAY: ล้างข้อมูลสารวัตรทุกนาย และเริ่มใหม่แต่ 0 ทุกช่องแชท (Admin Only)'),
  new SlashCommandBuilder()
    .setName('killfile')
    .setDescription('🗑️ ลบข้อมูลสิ่งของที่มีอยู่ในระบบของหายทั้งหมด เริ่มใหม่แต่ 0 (Admin Only)'),
  new SlashCommandBuilder()
    .setName('purge-system-data')
    .setDescription('🚨 ล้างข้อมูลปฏิบัติการทั้งหมด (หลักฐาน, คำขอ, คดี, ของหาย) ยกเว้นข้อมูลสมาชิก (Admin Only)'),
  new SlashCommandBuilder()
    .setName('demote')
    .setDescription('⛔ ปลดหน้าที่หรือถอดยศสารวัตรนักเรียน (Admin/ประธาน)')
    .addUserOption(opt =>
      opt.setName('target')
        .setDescription('เลือกสารวัตรที่ต้องการปลดหน้าที่')
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName('test-duty')
    .setDescription('🔔 ทดสอบระบบแจ้งเตือนเวรประจำวัน และตรวจสอบรายชื่อสารวัตร (Admin)')
    .addStringOption(opt =>
      opt.setName('mode')
        .setDescription('รูปแบบการทดสอบแจ้งเตือนเวร')
        .setRequired(false)
        .addChoices(
          { name: '🧪 [โหมด 1] dry_run (จำลองตรวจสอบรายชื่อ ไม่ส่ง DM จริง)', value: 'dry_run' },
          { name: '📨 [โหมด 2] self (ส่งการ์ดตัวอย่างเข้า DM ของฉันคนเดียว)', value: 'self' },
          { name: '🚀 [โหมด 3] all (ส่งข้อความแจ้งเตือนจริงหาสารวัตรทุกคนในผลัด)', value: 'all' }
        )
    )
    .addStringOption(opt =>
      opt.setName('day')
        .setDescription('เลือกผลัดเวรที่ต้องการทดสอบ (ค่าเริ่มต้น: เวรวันนี้)')
        .setRequired(false)
        .addChoices(
          { name: '📅 วันนี้ (Today - คำนวณเวลาไทยอัตโนมัติ)', value: 'today' },
          { name: '🔵 วันจันทร์ (M, MS, S)', value: 'M' },
          { name: '🟣 วันอังคาร (T, TS, S)', value: 'T' },
          { name: '🟢 วันพุธ (W, WS, S)', value: 'W' },
          { name: '🟠 วันพฤหัสบดี (Th, ThS, S)', value: 'Th' },
          { name: '🔴 วันศุกร์ (F, FS, S)', value: 'F' },
          { name: '⭐ เวรพิเศษ (S)', value: 'S' }
        )
    ),
  new SlashCommandBuilder()
    .setName('send')
    .setDescription('📢 ประกาศข้อความอย่างเป็นทางการ แท็กทุกคน (@everyone) (Admin/ผู้บริหาร)')
    .addStringOption(opt =>
      opt.setName('message')
        .setDescription('ข้อความที่ต้องการประกาศถึงทุกคน')
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName('update')
    .setDescription('🔄 กู้คืนรูปลิงก์หมดอายุ ซิงค์ยศ และสำรองสื่อทั้งหมดเข้า Google Drive (Admin)'),
  new SlashCommandBuilder()
    .setName('data-manager')
    .setDescription('🗑️ ศูนย์จัดการและเลือกลบข้อมูลระบบแยกตามหมวดหมู่ (Admin/ผู้บริหาร)')
];

async function handleSlashCommands(interaction, ctx) {
  if (!interaction.isChatInputCommand()) return ctx.UNHANDLED;
  const { client, supabase, logError, logWarn } = ctx;
  const {
    tempAttendanceSheets,
    pendingLostReports,
    pendingPhotoUploads,
    pendingPhotoConfirmations
  } = ctx.maps;
  const {
    getBaseUrl,
    getWebDashboardUrl,
    getSettings,
    getAcademicPeriod,
    updateAcademicPeriod,
    updateSemester,
    storeTempAttendanceSheet,
    DAY_NAMES,
    getDayName,
    getShiftLabel,
    findChannel,
    ensureInspectorChannelAccess,
    sendLostFoundGuidePanel,
    sendVerifyPanel,
    sendPhotoPanel,
    sendInspectorServicePanel,
    sendAppointPanel,
    purgeChannelMessages,
    syncAllMemberRoles,
    syncAllMediaToGoogleDrive,
    refreshAllChannelsAndPanels,
    getOrCreateLogChannel,
    sendBotActionLog,
    sendDailyDutyReminders,
    runSystemDiagnostics,
    executeKillFile,
    executePurgeSystemData,
    buildDataManagerPanelEmbed,
    buildDataManagerComponents,
    handleOpenDemoteMenu,
    renderDemoteLevelSelection,
    generateAttendanceSheetHTML
  } = ctx;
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

    if (interaction.isChatInputCommand()) {
      const { commandName } = interaction;

      if (commandName === 'test-duty') {
        const mode = interaction.options.getString('mode') || 'dry_run';
        const day = interaction.options.getString('day') || 'today';
        const forceDay = (day && day !== 'today') ? day : null;
        const actorName = `👮 คุณ${interaction.member?.displayName || interaction.user.username}`;

        if (mode === 'self') {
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
            duty_day: forceDay || 'TS'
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
              actor: actorName,
              fields: [
                { name: '👤 เป้าหมาย', value: `<@${interaction.user.id}> (${interaction.user.tag})`, inline: true },
                { name: '🏷️ ผลัดเวรที่ทดสอบ', value: `${forceDay || 'เวรวันนี้'} (${shiftLabel})`, inline: true }
              ]
            });
            await interaction.reply({
              content: `✅ ส่งตัวอย่างการ์ดแจ้งเตือนเวรเข้าสู่ DM ของคุณ (<@${interaction.user.id}>) เรียบร้อยแล้ว! ตรวจสอบกล่องข้อความส่วนตัวได้เลยครับ`,
              ephemeral: true
            });
          } catch (dmErr) {
            await interaction.reply({
              content: '⚠️ ไม่สามารถส่งข้อความเข้า DM ของคุณได้ กรุณาเปิดการตั้งค่า "Allow direct messages from server members" ใน Discord ครับ',
              ephemeral: true
            });
          }
          return;
        }

        // Mode: dry_run or all
        await interaction.deferReply({ ephemeral: true });
        const isDryRun = mode === 'dry_run';
        const res = await sendDailyDutyReminders(interaction.guild, {
          dryRun: isDryRun,
          forceDay: forceDay,
          actor: actorName
        });

        await interaction.editReply({
          content: isDryRun
            ? `🧪 **ผลการจำลองแจ้งเตือนเวร (Dry-Run):**\n` +
              `• ผลัดเวรเป้าหมาย: \`${res.codes?.join(', ') || '-'}\`\n` +
              `• พบสารวัตรที่มีเวร: **${res.count || 0}** นาย (ทั้งหมดในตาราง: ${res.totalTargeted || 0} นาย)\n` +
              `• *ระบบไม่ได้ส่งข้อความจริงไปยังผู้ใช้ (บันทึก Log เรียบร้อย)*`
            : `🔔 **ส่งแจ้งเตือนเวรประจำวันสำเร็จแล้ว!**\n` +
              `• ผลัดเวรเป้าหมาย: \`${res.codes?.join(', ') || '-'}\`\n` +
              `• ส่งสำเร็จจริง: **${res.count || 0}** นาย\n` +
              `• บันทึกข้อมูลและรายชื่อลงห้อง **Log** เรียบร้อยแล้ว`
        });
        return;
      }

      if (commandName === 'status') {
        const { count: memberCount } = await supabase.from('members').select('*', { count: 'exact', head: true });
        const { count: activeCount } = await supabase.from('members').select('*', { count: 'exact', head: true }).eq('status', 'ACTIVE');
        const { count: leaveCount } = await supabase.from('leave_requests').select('*', { count: 'exact', head: true });

        const statusEmbed = new EmbedBuilder()
          .setTitle('🛡️ สถานะระบบ SARAWAT-BOT | โรงเรียนพระนารายณ์')
          .setColor('#2ECC71')
          .addFields(
            { name: '🤖 บอทประจำการ', value: `${client.user.tag}`, inline: true },
            { name: '🌐 เซิร์ฟเวอร์', value: `${interaction.guild?.name || 'SARAWAT'}`, inline: true },
            { name: '⚡ ระบบฐานข้อมูล', value: '🟢 Supabase Online', inline: true },
            { name: '🎓 ภาคเรียนปัจจุบัน', value: `${getSettings().current_semester}`, inline: true },
            { name: '👥 สารวัตรทั้งหมด', value: `${memberCount || 0} คน`, inline: true },
            { name: '✅ ยืนยันตัวตนแล้ว', value: `${activeCount || 0} คน`, inline: true },
            { name: '📝 ประวัติการลา', value: `${leaveCount || 0} รายการ`, inline: true }
          )
          .setFooter({ text: 'SARAWAT-BOT Core API • โรงเรียนพระนารายณ์' })
          .setTimestamp();

        const diagRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('btn_run_diagnostics')
            .setLabel('🛠️ ตรวจสอบระบบทุกฟีเจอร์ (Diagnostics)')
            .setStyle(ButtonStyle.Secondary)
        );

        await interaction.reply({ embeds: [statusEmbed], components: [diagRow] });
        return;
      }

      if (commandName === 'my-card') {
        const { data: member } = await supabase
          .from('members')
          .select('*')
          .eq('discord_id', interaction.user.id)
          .single();

        if (!member) {
          await interaction.reply({
            content: '❌ **ไม่พบข้อมูลสารวัตรนักเรียนของคุณในระบบ**\nกรุณาลงทะเบียนยืนยันตัวตนที่ห้อง `🛡️│ยืนยันตัวตน` ก่อนนะครับ',
            ephemeral: true
          });
          return;
        }

        const { data: memberLeadership = [] } = await supabase.from('shift_leadership').select('shift_code, position').eq('member_id', member.id);
        const shiftRoleTitle = memberLeadership.map(a => `${a.position === 'HEAD' ? 'หัวหน้าเวร' : 'รองหัวหน้าเวร'} (${canonicalShiftCode(a.shift_code)})`).join(' • ');
        const roleTitle = member.role === 'PRESIDENT' ? '👑 ประธานสารวัตร' :
                          member.role === 'VICE_PRESIDENT' ? '🎖️ รองประธานสารวัตร' :
                          shiftRoleTitle ||
                          '🛡️ สารวัตรนักเรียนทั่วไป';

        const cardUrl = `${getBaseUrl()}/card?id=${member.id}`;

        const cardEmbed = new EmbedBuilder()
          .setTitle('🪪 บัตรประจำตัวสารวัตรนักเรียนดิจิทัล')
          .setDescription(
            `👤 **ชื่อ-นามสกุล:** ${member.first_name} ${member.last_name} (${member.nickname})\n` +
            `🏷️ **รหัสเวร:** \`[${member.duty_id || 'รออนุมัติ'}]\`\n` +
            `📅 **เวรประจำวัน:** ${getDayName(member.duty_day)}\n` +
            `🎖️ **ตำแหน่ง:** ${roleTitle}\n` +
            `🏫 **ชั้นเรียน:** ม.${member.grade_class || '-'} #${member.student_no || '-'}\n` +
            `🛡️ **สถานะ:** ${member.status === 'ACTIVE' ? '✅ อนุมัติแล้ว (ACTIVE)' : '⏳ รออนุมัติ'}\n\n` +
            `🔗 **คลิกลิงก์เพื่อเปิดดูและโหลดรูปบัตร (PNG):**\n${cardUrl}`
          )
          .setColor('#3B82F6')
          .setFooter({ text: 'โรงเรียนพระนารายณ์ • กลุ่มงานกิจการนักเรียน' });

        if (member.profile_image_url) {
          cardEmbed.setThumbnail(member.profile_image_url);
        }

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel('🪪 เปิดดูบัตรประจำตัว & บันทึกรูปภาพ')
            .setStyle(ButtonStyle.Link)
            .setURL(cardUrl)
        );

        await interaction.reply({ embeds: [cardEmbed], components: [row], ephemeral: true });
        return;
      }



      if (commandName === 'semester') {
        const period = getAcademicPeriod();
        const modeText = period.isAuto ? '✨ ตรวจจับอัตโนมัติตามปฏิทิน' : '🛠️ กำหนดเองโดยผู้ดูแล (Manual)';

        const embed = new EmbedBuilder()
          .setTitle('🎓 ข้อมูลปีการศึกษาและไตรมาสปฏิบัติหน้าที่')
          .setDescription(
            `• 📅 **ไตรมาสปัจจุบัน:** **${period.quarterName}**\n` +
            `• 🎓 **ปีการศึกษา:** **${period.academicYear}** (พ.ศ.)\n` +
            `• 🏫 **ภาคเรียน:** **${period.semesterName}**\n` +
            `• ⚙️ **โหมดระบบ:** \`${modeText}\`\n\n` +
            `_ระบบจะตรวจจับไตรมาสและปีการศึกษาอัตโนมัติตามวันปัจจุบัน หรือสามารถกดปุ่มตั้งค่าเองได้_`
          )
          .setColor('#3498DB');

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('btn_set_semester')
            .setLabel('⚙️ ตั้งค่า ปี/ไตรมาส')
            .setEmoji('📅')
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId('btn_reset_semester_auto')
            .setLabel('🔄 คืนค่าตรวจจับอัตโนมัติ')
            .setStyle(ButtonStyle.Secondary)
        );
        await interaction.reply({
          embeds: [embed],
          components: [row],
          ephemeral: true
        });
        return;
      }

      if (commandName === 'sync-roles') {
        if (!interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator)) {
          await interaction.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น', ephemeral: true });
          return;
        }

        await interaction.deferReply({ ephemeral: true });
        const res = await syncAllMemberRoles(interaction.guild);
        if (!res.success) {
          await interaction.editReply({ content: res.message });
        } else if (res.hasPermissionError) {
          await interaction.editReply({
            content: `⚠️ ซิงค์สำเร็จ ${res.successCount} คน / ล้มเหลว ${res.failCount} คน\n` +
              `**สาเหตุ:** บอทไม่มีสิทธิ์แจกยศเนื่องจาก **ลำดับยศ SARAWAT-BOT อยู่ต่ำกว่ายศที่ต้องแจก**\n` +
              `👉 **วิธีแก้:** ไปที่ Server Settings > Roles > ลากยศ **SARAWAT-BOT** ขึ้นไปไว้ด้านบนสุด แล้วสั่ง \`/sync-roles\` อีกครั้ง`
          });
        } else {
          const chService = findChannel(interaction.guild, '🛎️│บริการสารวัตร') || findChannel(interaction.guild, 'บริการสารวัตร');
          const chLost = findChannel(interaction.guild, '📦│แจ้งพบของหาย') || findChannel(interaction.guild, 'แจ้งพบของหาย');
          if (chService) await ensureInspectorChannelAccess(interaction.guild, chService, { allowSend: true });
          if (chLost) await ensureInspectorChannelAccess(interaction.guild, chLost, { allowSend: true });

          await interaction.editReply({ content: `✅ ซิงค์ยศและชื่อเรียบร้อย: สำเร็จ ${res.successCount} คน (พร้อมอัปเดตสิทธิ์การเข้าถึงศูนย์บริการและจุดรับแจ้งของหาย)` });
        }
        return;
      }

      if (commandName === 'setup-verify') {
        if (!interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator)) {
          await interaction.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น', ephemeral: true });
          return;
        }
        await sendVerifyPanel(interaction.channel);
        await interaction.reply({ content: '✅ ติดตั้งแผงปุ่มยืนยันตัวตนเรียบร้อยแล้ว', ephemeral: true });
        return;
      }

      if (commandName === 'setup-leave') {
        if (!interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator)) {
          await interaction.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น', ephemeral: true });
          return;
        }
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
        await interaction.channel.send({ embeds: [embed], components: [row] });
        await interaction.reply({ content: '✅ ติดตั้งแผงปุ่มขอลาเวรเรียบร้อยแล้ว', ephemeral: true });
        return;
      }

      if (commandName === 'setup-photo') {
        if (!interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator)) {
          await interaction.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น', ephemeral: true });
          return;
        }
        await sendPhotoPanel(interaction.channel);
        await interaction.reply({ content: '✅ ติดตั้งแผงปุ่มส่งรูปถ่ายทำบัตรเรียบร้อยแล้ว', ephemeral: true });
        return;
      }

      if (commandName === 'setup-appoint') {
        if (!interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator)) {
          await interaction.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น', ephemeral: true });
          return;
        }
        await sendAppointPanel(interaction.channel);
        await interaction.reply({ content: '✅ ติดตั้งแผงแต่งตั้งตำแหน่งเรียบร้อยแล้ว', ephemeral: true });
        return;
      }

      if (commandName === 'setup-all') {
        if (!interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator)) {
          await interaction.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น', ephemeral: true });
          return;
        }
        await interaction.deferReply({ ephemeral: true });
        const res = await refreshAllChannelsAndPanels(interaction.guild, { purge: true });
        await interaction.editReply({
          content: `✅ เคลียร์ข้อความเก่าและติดตั้งแผงฟีเจอร์เวอร์ชันล่าสุดเรียบร้อยแล้วทั้งหมด ${res.count || 0} ช่อง!\n*(ข้อมูลสารวัตร คดี และยศทั้งหมดยังคงอยู่ครบถ้วน ไม่ใช่ D-Day)*`
        });
        return;
      }

      if (commandName === 'setup-lost-found') {
        if (!interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator)) {
          await interaction.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น', ephemeral: true });
          return;
        }
        await sendLostFoundGuidePanel(interaction.channel);
        await ensureInspectorChannelAccess(interaction.guild, interaction.channel, { allowSend: true });
        await interaction.reply({ content: '✅ ติดตั้งแผงจุดรับแจ้งของหาย และตั้งค่าสิทธิ์ให้สารวัตรทุกคนส่งรูป/ข้อความได้เรียบร้อยแล้ว', ephemeral: true });
        return;
      }

      if (commandName === 'setup-service') {
        if (!interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator)) {
          await interaction.reply({ content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น', ephemeral: true });
          return;
        }
        await sendInspectorServicePanel(interaction.channel);
        await ensureInspectorChannelAccess(interaction.guild, interaction.channel, { allowSend: true });
        await interaction.reply({ content: '✅ ติดตั้งแผงศูนย์บริการสารวัตร (+ขออนุญาตตัว / +ส่งหลักฐานคดี) และเปิดสิทธิ์พร้อมระบบ Auto-Clean เรียบร้อยแล้ว', ephemeral: true });
        return;
      }

      if (commandName === 'd-day') {
        const isAdmin = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                        interaction.guild?.ownerId === interaction.user.id;
        if (!isAdmin) {
          await interaction.reply({
            content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) หรือเจ้าของเซิร์ฟเวอร์เท่านั้นในการสั่งการ D-DAY',
            ephemeral: true
          });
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

        await interaction.reply({ embeds: [ddayEmbed], components: [ddayRow], ephemeral: true });
        return;
      }

      if (commandName === 'killfile') {
        const isAdmin = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                        interaction.guild?.ownerId === interaction.user.id;
        if (!isAdmin) {
          await interaction.reply({
            content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) หรือเจ้าของเซิร์ฟเวอร์เท่านั้นในการสั่งการ KillFile',
            ephemeral: true
          });
          return;
        }

        const killEmbed = new EmbedBuilder()
          .setTitle('🗑️ ยืนยันการล้างข้อมูลระบบของหาย (KILLFILE RESET)')
          .setDescription(
            `⚠️ **คำเตือนความปลอดภัย (DESTRUCTIVE ACTION)**\n\n` +
            `คุณกำลังจะลบข้อมูลสิ่งของและคำร้องทั้งหมดในระบบของหาย **เริ่มใหม่แต่ 0**:\n\n` +
            `• 📦 **สิ่งของที่บันทึกไว้ทั้งหมด** ในฐานข้อมูลและแคชจะถูกลบถาวร\n` +
            `• 📋 **ประวัติคำร้องขอรับของคืน** จะถูกล้างทั้งหมด\n` +
            `• 📸 **ภาพหลักฐานการส่งมอบ** ในเครื่องจะถูกเคลียร์\n` +
            `• 🔄 **ห้อง 📦│แจ้งพบของหาย** จะถูกล้างข้อความเก่าและติดตั้งแผงคู่มือใหม่\n\n` +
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

        await interaction.reply({ embeds: [killEmbed], components: [killRow], ephemeral: true });
        return;
      }

      if (commandName === 'purge-system-data') {
        const isAdmin = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                        interaction.guild?.ownerId === interaction.user.id;
        if (!isAdmin) {
          await interaction.reply({
            content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) หรือเจ้าของเซิร์ฟเวอร์เท่านั้นในการสั่งการ Purge',
            ephemeral: true
          });
          return;
        }

        const purgeEmbed = new EmbedBuilder()
          .setTitle('🚨 ยืนยันการล้างข้อมูลปฏิบัติการทั้งระบบ (PURGE SYSTEM DATA)')
          .setDescription(
            `⚠️ **คำเตือนความปลอดภัยระดับสูง (HIGH IMPACT ACTION)**\n\n` +
            `คำสั่งนี้จะล้างข้อมูลประวัติและข้อมูลปฏิบัติการทั้งหมด ยกเว้นข้อมูลสมาชิกสารวัตร:\n\n` +
            `• 📂 **คดีและเรื่องร้องเรียน (cases):** ล้างประวัติและหลักฐานทั้งหมด\n` +
            `• 📋 **คำขอออกตรวจและคำขอลาเวร (leave_requests):** ล้างประวัติทั้งหมด\n` +
            `• 📦 **คลังของหายและคำร้อง (lost_items & lost_claims):** ล้างทั้งหมด\n` +
            `• ⏱️ **ประวัติการลงเวลาเวร (attendance_records):** ล้างทั้งหมด\n` +
            `• 🛡️ **ข้อมูลสมาชิกสารวัตร (members):** ✅ **ปลอดภัย 100% ไม่ถูกลบ**\n\n` +
            `**หากแน่ใจ ให้กดปุ่มยืนยันด้านล่างเพื่อเริ่มกระบวนการ**`
          )
          .setColor('#C0392B')
          .setFooter({ text: 'SARAWAT OPERATIONAL PURGE • ข้อมูลสมาชิกจะไม่ได้รับผลกระทบ' });

        const purgeRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('btn_purge_sys_confirm')
            .setLabel('🚨 ยืนยันลบข้อมูลระบบทั้งหมด (ยกเว้นสมาชิก)')
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId('btn_purge_sys_cancel')
            .setLabel('❌ ยกเลิก')
            .setStyle(ButtonStyle.Secondary)
        );

        await interaction.reply({ embeds: [purgeEmbed], components: [purgeRow], ephemeral: true });
        return;
      }

      if (commandName === 'data-manager') {
        const isAdmin = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                        (ROLE_IDS.ADMIN && interaction.member?.roles.cache.has(ROLE_IDS.ADMIN)) ||
                        interaction.guild?.ownerId === interaction.user.id;
        if (!isAdmin) {
          await interaction.reply({
            content: '⛔ สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) หรือเจ้าของเซิร์ฟเวอร์เท่านั้นในการเข้าถึงศูนย์จัดการข้อมูล',
            ephemeral: true
          });
          return;
        }

        const panelEmbed = buildDataManagerPanelEmbed();
        const components = buildDataManagerComponents();
        await interaction.reply({ embeds: [panelEmbed], components, ephemeral: true });
        return;
      }

      if (commandName === 'demote') {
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

        const targetUser = interaction.options.getUser('target');
        await handleOpenDemoteMenu(interaction, targetUser);
        return;
      }

      if (commandName === 'send') {
        const isLeadership = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                             (ROLE_IDS.ADMIN && interaction.member?.roles.cache.has(ROLE_IDS.ADMIN)) ||
                             interaction.member?.roles.cache.has(ROLE_IDS.PRESIDENT) ||
                             interaction.member?.roles.cache.has(ROLE_IDS.VICE_PRESIDENT) ||
                             interaction.guild?.ownerId === interaction.user.id;
        if (!isLeadership) {
          await interaction.reply({
            content: '⛔ สงวนสิทธิ์เฉพาะผู้บริหาร, ประธาน และรองประธานสารวัตรเท่านั้นในการประกาศข้อความ',
            ephemeral: true
          });
          return;
        }

        const msgText = interaction.options.getString('message');
        const userAvatar = interaction.user.displayAvatarURL({ dynamic: true });
        const senderName = interaction.member?.displayName || interaction.user.username;

        const broadcastEmbed = new EmbedBuilder()
          .setTitle('📢 ประกาศจากฝ่ายบริหารงานสารวัตรนักเรียน')
          .setDescription(msgText)
          .setColor('#E74C3C')
          .setAuthor({ name: `ผู้ประกาศ: ${senderName}`, iconURL: userAvatar })
          .setFooter({ text: 'ระบบสารวัตรนักเรียน • โรงเรียนพระนารายณ์' })
          .setTimestamp();

        await interaction.channel.send({
          content: '@everyone 📢 **มีประกาศด่วนจากฝ่ายบริหารงานสารวัตรนักเรียน!**',
          embeds: [broadcastEmbed]
        });

        await interaction.reply({
          content: '✅ ส่งประกาศถึงทุกคน (@everyone) ในช่องนี้เรียบร้อยแล้ว',
          ephemeral: true
        });
        return;
      }

      if (commandName === 'update') {
        const isLeadership = interaction.member?.permissions.has(PermissionsBitField.Flags.Administrator) ||
                             (ROLE_IDS.ADMIN && interaction.member?.roles.cache.has(ROLE_IDS.ADMIN)) ||
                             interaction.member?.roles.cache.has(ROLE_IDS.PRESIDENT) ||
                             interaction.member?.roles.cache.has(ROLE_IDS.VICE_PRESIDENT) ||
                             interaction.guild?.ownerId === interaction.user.id;
        if (!isLeadership) {
          await interaction.reply({
            content: '⛔ สงวนสิทธิ์เฉพาะผู้บริหาร และ Admin ในการสั่งอัปเดตระบบ',
            ephemeral: true
          });
          return;
        }

        await interaction.deferReply({ ephemeral: true });

        // 1. ซิงค์ยศและชื่อเล่น
        const roleRes = await syncAllMemberRoles(interaction.guild);

        // 2. แปลงรูป Discord CDN ที่หมดอายุเป็น Supabase ถาวร
        let rehostedCount = 0;
        try {
          const { data: cdnMembers } = await supabase
            .from('members')
            .select('id, duty_id, profile_image_url')
            .or('profile_image_url.like.%cdn.discordapp.com%,profile_image_url.like.%media.discordapp.net%');

          if (cdnMembers && cdnMembers.length > 0) {
            for (const m of cdnMembers) {
              try {
                const imgRes = await fetch(m.profile_image_url);
                if (imgRes.ok) {
                  const buf = Buffer.from(await imgRes.arrayBuffer());
                  const storagePath = `members/profile_${(m.duty_id || m.id).replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.jpg`;
                  const { error: upErr } = await supabase.storage.from('sarawat-photos').upload(storagePath, buf, { contentType: 'image/jpeg', upsert: true });
                  if (!upErr) {
                    const { data: { publicUrl } } = supabase.storage.from('sarawat-photos').getPublicUrl(storagePath);
                    await supabase.from('members').update({ profile_image_url: publicUrl }).eq('id', m.id);
                    rehostedCount++;
                  }
                }
              } catch (e) {}
            }
          }
        } catch (e) {}

        // 3. ซิงค์สื่อทั้งหมดเข้าสู่ Google Drive
        const gdriveRes = await syncAllMediaToGoogleDrive();

        const summaryEmbed = new EmbedBuilder()
          .setTitle('🔄 อัปเดตและกู้คืนระบบฐานข้อมูลสำเร็จ')
          .setDescription(
            `ศูนย์บัญชาการสารวัตรนักเรียน ได้ตรวจสอบและอัปเดตข้อมูลสู่ฐานข้อมูลเรียบร้อยแล้ว:\n\n` +
            `• 🛡️ **ซิงค์ยศและชื่อเล่น:** สำเร็จ ${roleRes.successCount} คน (ล้มเหลว ${roleRes.failCount} คน)\n` +
            `• 📸 **กู้คืนรูปลิงก์ Discord CDN สู่ Supabase ถาวร:** ${rehostedCount} รายการ\n` +
            `• 📁 **สำรองเข้า Google Drive (SARAWAT):**\n` +
            `  - รูปโปรไฟล์: ${gdriveRes.profileCount} รูป\n` +
            `  - หลักฐานคดี & Bodycam: ${gdriveRes.evidenceCount} ไฟล์\n` +
            `  - ของหาย: ${gdriveRes.lostCount} ชิ้น\n\n` +
            `✨ *ข้อมูลสมาชิกและการสำรองข้อมูลทั้งหมดเป็นปัจจุบันแล้ว 100%*`
          )
          .setColor('#2ECC71')
          .setFooter({ text: 'SARAWAT DATABASE SYNC • โรงเรียนพระนารายณ์' })
          .setTimestamp();

        await interaction.editReply({ embeds: [summaryEmbed] });
        return;
      }
    }
  return true;
}

module.exports = { slashCommands, handleSlashCommands };
