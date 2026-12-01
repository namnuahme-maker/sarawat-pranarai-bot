const http = require('http');
const fs = require('fs');
const path = require('path');

function createBotHttpServer(ctx) {
  const { client, supabase, botRoot, generateCardHTML } = ctx;
  const { getWebDashboardUrl, findChannel } = ctx;
  const { tempAttendanceSheets, pendingPhotoConfirmations } = ctx.maps;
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

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  // 🖼️ เส้นทางดาวน์โหลดไฟล์รูปภาพ Static: /assets/*
  if (parsedUrl.pathname.startsWith('/assets/')) {
    const filename = path.basename(parsedUrl.pathname);
    const assetPath = path.join(botRoot, 'assets', filename);
    if (fs.existsSync(assetPath)) {
      const ext = path.extname(filename).toLowerCase();
      const mimeType = ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg' : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mimeType, 'Cache-Control': 'public, max-age=86400' });
      fs.createReadStream(assetPath).pipe(res);
      return;
    }
  }

  // 🔲 เส้นทางเครื่องมือครอปรูปถ่าย (Redirect ไปยัง Web Dashboard)
  if (parsedUrl.pathname === '/crop' || parsedUrl.pathname === '/crop.html') {
    res.writeHead(302, { 'Location': `${getWebDashboardUrl()}/crop${parsedUrl.search}` });
    res.end();
    return;
  }

  // 🪪 เส้นทางเปิดดูบัตรประจำตัวสารวัตรนักเรียน: /card?id=UUID หรือ /verify?id=UUID
  if (parsedUrl.pathname === '/card' || parsedUrl.pathname === '/verify' || parsedUrl.pathname.startsWith('/card/')) {
    let memberId = parsedUrl.searchParams.get('id');
    if (!memberId && parsedUrl.pathname.startsWith('/card/')) {
      memberId = parsedUrl.pathname.replace('/card/', '').split('/')[0].trim();
    }

    if (!memberId) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h3>⚠️ กรุณาระบุรหัสสมาชิก (?id=UUID)</h3>');
      return;
    }

    try {
      const { data: member, error } = await supabase
        .from('members')
        .select('*')
        .or(`id.eq.${memberId},discord_id.eq.${memberId}`)
        .maybeSingle();

      if (error || !member) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`
          <!DOCTYPE html>
          <html lang="th">
          <head><meta charset="UTF-8"><title>ไม่พบบัตร</title>
          <style>body{font-family:sans-serif;background:#0f172a;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;}
          .box{background:#1e293b;padding:30px;border-radius:12px;text-align:center;max-width:400px;}</style></head>
          <body><div class="box"><h2>❌ ไม่พบข้อมูลบัตร</h2><p>ไม่พบรหัสสมาชิกนี้ในฐานข้อมูลสารวัตรนักเรียน</p></div></body>
          </html>
        `);
        return;
      }

      const cardHtml = generateCardHTML(member);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=60'
      });
      res.end(cardHtml);
      return;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<h3>เกิดข้อผิดพลาดในการโหลดบัตร: ${err.message}</h3>`);
      return;
    }
  }

  if (parsedUrl.pathname === '/health' || parsedUrl.pathname === '/ping') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', uptime: process.uptime(), bot: client.user ? client.user.tag : 'connecting' }));
    return;
  }

  // 📸 Webhook รับแจ้งเตือนจากเว็บเมื่อผู้ใช้ครอปรูปเสร็จแล้ว (แทน polling 5 วินาที)
  if (parsedUrl.pathname === '/api/discord/crop-completed' && req.method === 'POST') {
    const expectedSecret = process.env.WEBHOOK_SECRET;
    const providedSecret = req.headers['x-api-key'] || parsedUrl.searchParams.get('secret');
    if (expectedSecret && providedSecret !== expectedSecret) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized: Invalid API secret' }));
      return;
    }
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        if (data.memberId) pendingPhotoConfirmations.delete(data.memberId);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // 📦 เส้นทางรับประกาศส่งมอบของหาย: POST /api/discord/announce-handover
  if (parsedUrl.pathname === '/api/discord/announce-handover' && req.method === 'POST') {
    const expectedSecret = process.env.WEBHOOK_SECRET;
    const providedSecret = req.headers['x-api-key'] || parsedUrl.searchParams.get('secret');
    if (expectedSecret && providedSecret !== expectedSecret) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized: Invalid API secret' }));
      return;
    }
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const data = JSON.parse(body || '{}');
        const {
          item_code,
          title,
          claimant_name,
          claimant_contact,
          delivered_by,
          delivered_by_duty_id,
          handover_photo_base64
        } = data;

        const targetGuild = client.guilds.cache.get(process.env.GUILD_ID) || client.guilds.cache.first();
        if (!targetGuild) throw new Error('No guild found');

        const chLostFound = findChannel(targetGuild, '📦│แจ้งพบของหาย') ||
          findChannel(targetGuild, 'แจ้งพบของหาย') ||
          targetGuild.channels.cache.find(c => c.name.includes('ของหาย'));

        if (!chLostFound) throw new Error('Channel 📦│แจ้งพบของหาย not found');

        const files = [];
        let filename = 'handover.jpg';
        if (handover_photo_base64) {
          const buf = Buffer.from(handover_photo_base64.split(',').pop(), 'base64');
          filename = `handover_${(item_code || Date.now()).toString().replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`;
          files.push(new AttachmentBuilder(buf, { name: filename }));
        }

        const embed = new EmbedBuilder()
          .setTitle(`🎉 ส่งมอบสิ่งของคืนเจ้าของเรียบร้อยแล้ว! [${item_code || ''}]`)
          .setDescription(
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `🏷️ **สิ่งของ:** ${title || '-'}\n` +
            `👤 **ผู้รับคืน:** ${claimant_name || '-'} (${claimant_contact || '-'})\n` +
            `🛡️ **สารวัตรผู้ส่งมอบ:** ${delivered_by || '-'} \`[${delivered_by_duty_id || '-'}]\`\n` +
            `📅 **วันเวลา:** ${new Date().toLocaleDateString('th-TH')} (${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })})\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
            `*✅ บันทึกรูปหลักฐาน (Discord CDN) และปิดเคสลงระบบสารสนเทศเรียบร้อยแล้ว*`
          )
          .setColor('#2ECC71')
          .setFooter({ text: 'SARAWAT LOST & FOUND • โรงเรียนพระนารายณ์' })
          .setTimestamp();

        if (files.length > 0) {
          embed.setImage(`attachment://${filename}`);
        }

        const sentMsg = await chLostFound.send({ embeds: [embed], files });
        const discordPhotoUrl = (sentMsg.attachments && sentMsg.attachments.first()) ? sentMsg.attachments.first().url : null;

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, discord_photo_url: discordPhotoUrl }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  // เส้นทางเปิดดู/พิมพ์ใบเช็คชื่อชั่วคราว: /sheet/:id
  if (parsedUrl.pathname.startsWith('/sheet/')) {
    const sheetId = parsedUrl.pathname.replace('/sheet/', '').split('/')[0].trim();
    let sheet = tempAttendanceSheets.get(sheetId) || await tempAttendanceSheets.getOrRestore(sheetId);
    let htmlContent = sheet && Date.now() <= sheet.expiresAt ? sheet.html : null;

    // หากไม่พบในหน่วยความจำ RAM (เช่น บอทเพิ่งรีสตาร์ต หรือสร้างจากเครื่อง Local / Render คนละตัว)
    // ให้ดึงไฟล์จาก Supabase Storage โดยตรง
    if (!htmlContent && supabase && supabase.storage) {
      try {
        const { data, error } = await supabase.storage.from('sarawat-photos').download(`temp-sheets/${sheetId}.html`);
        if (!error && data) {
          htmlContent = await data.text();
          // แคชกลับเข้า memory เพื่อความรวดเร็วในการเปิดซ้ำ
          tempAttendanceSheets.set(sheetId, {
            html: htmlContent,
            dayName: 'กู้คืนจาก Supabase Storage',
            createdAt: Date.now(),
            expiresAt: Date.now() + 60 * 60 * 1000
          });
        }
      } catch (storageErr) {
        console.error('[TEMP-SHEET] Error reading from Supabase Storage:', storageErr.message);
      }
    }

    if (!htmlContent) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`
        <!DOCTYPE html>
        <html lang="th">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>เอกสารหมดอายุ - SARAWAT BOT</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Sarabun", sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: #1e293b; padding: 2.5rem; border-radius: 12px; border: 1px solid #334155; text-align: center; max-width: 440px; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }
            h2 { color: #f87171; margin-top: 0; }
            p { color: #94a3b8; font-size: 14px; line-height: 1.6; }
            .badge { display: inline-block; background: #7f1d1d; color: #fca5a5; padding: 4px 10px; border-radius: 9999px; font-size: 12px; margin-bottom: 12px; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="badge">⏰ EXPIRED</div>
            <h2>ลิ้งก์เอกสารนี้หมดอายุแล้ว</h2>
            <p>เอกสารชั่วคราวถูกลบออกจากหน่วยความจำแล้ว เพื่อความปลอดภัยและประหยัดพื้นที่</p>
            <p>กรุณากดขอใบตารางเช็คชื่อใหม่จากช่อง Discord</p>
          </div>
        </body>
        </html>
      `);
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    res.end(htmlContent);
    return;
  }

  // API Route: รับแจ้งเหตุจาก Google Apps Script เข้า Supabase + Discord
  if (req.method === 'POST' && parsedUrl.pathname === '/api/cases') {
    const expectedSecret = process.env.WEBHOOK_SECRET;
    const providedSecret = req.headers['x-api-key'] || parsedUrl.searchParams.get('secret');

    if (expectedSecret && providedSecret !== expectedSecret) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized: Invalid API secret' }));
      return;
    }

    let body = '';
    let aborted = false;

    req.on('data', chunk => {
      if (aborted) return;
      body += chunk;
      if (body.length > 1e6) { // ป้องกัน DoS: จำกัดขนาด Payload สูงสุด 1MB
        aborted = true;
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Payload Too Large (Max 1MB)' }));
        req.destroy();
      }
    });

    req.on('end', async () => {
      if (aborted) return;
      try {
        const payload = JSON.parse(body);
        const caseId = payload.case_id || ('CASE-' + Math.floor(1000 + Math.random() * 9000));
        
        const reporterNameWithGrade = `${payload.reporter_name || 'ไม่ประสงค์ออกนาม'}${payload.reporter_grade && payload.reporter_grade !== '-' ? ` (ชั้น ${payload.reporter_grade})` : ''}`;
        
        // 1. บันทึกลง Supabase cases table
        await supabase.from('cases').insert({
          case_id: caseId,
          reporter_email: payload.reporter_email || 'anonymous@pranarai.ac.th',
          reporter_name: reporterNameWithGrade,
          incident_date_time: payload.incident_date_time || new Date().toISOString(),
          location: (payload.contact_info && payload.contact_info !== '-' && String(payload.contact_info).trim() !== '') ? String(payload.contact_info).trim() : ((payload.location && payload.location !== 'โรงเรียนพระนารายณ์') ? String(payload.location).trim() : 'ไม่ระบุ'),
          category: payload.category || 'รับเรื่องร้องเรียน',
          description: payload.description || 'ไม่มีรายละเอียด',
          evidence_urls: Array.isArray(payload.evidence_urls) ? payload.evidence_urls : (payload.evidence_url ? [payload.evidence_url] : []),
          status: payload.status || 'PENDING'
        }).catch(err => console.warn('Supabase case insert error:', err.message));

        // 2. ส่งข้อความเข้า Discord #🔔│แจ้งเหตุใหม่-google-form
        const incidentChannelId = process.env.INCIDENT_CHANNEL_ID || '1567570890084843530';
        const incidentChannel = await client.channels.fetch(incidentChannelId).catch(() => null);
        if (incidentChannel) {
          const desc = payload.description || '';
          const isUrgent = desc.includes('บุหรี่') || desc.includes('สารเสพติด') || desc.includes('ทะเลาะ') || desc.includes('ยา') || desc.includes('ตีกัน') || desc.includes('อาวุธ') || desc.includes('มีด') || desc.includes('ขโมย');
          const embed = new EmbedBuilder()
            .setTitle(`${isUrgent ? '🔥 [เหตุด่วนความปลอดภัย]' : '🚨 [แจ้งเหตุใหม่]'} รหัสคดี: ${caseId}`)
            .setDescription(
              `ผู้ส่งเหตุ: ${reporterNameWithGrade}\n` +
              `อีเมล: ${payload.reporter_email || 'ไม่ระบุ'}\n` +
              `ข้อมูลติดต่อกลับ: ${payload.contact_info || '-'}\n` +
              `เรื่อง + บอกวันที่ ที่เกิดเหตุ: ${desc || '-'}\n` +
              `สถานะ: ⏳ รอดำเนินการ (รอสารวัตร/หัวหน้าเวรรับเรื่อง)`
            )
            .setColor(isUrgent ? '#C0392B' : '#E74C3C')
            .setFooter({ text: `ระบบรับเรื่องร้องเรียน สารวัตรนักเรียน โรงเรียนพระนารายณ์ • เวลา: ${payload.timestamp || new Date().toLocaleString('th-TH')}` })
            .setTimestamp();

          if (payload.evidence_url && (payload.evidence_url.startsWith('http://') || payload.evidence_url.startsWith('https://'))) {
            embed.addFields({ name: '📂 หลักฐานแนบ', value: `[คลิกเพื่อเปิดดูไฟล์หลักฐานใน Google Drive](${payload.evidence_url})` });
          }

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

          await incidentChannel.send({
            content: '@here มีรายงานแจ้งเหตุใหม่เข้ามา',
            embeds: [embed],
            components: [row]
          });
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, case_id: caseId }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // API Route: รับคำร้องแจ้งของหายจาก Google Apps Script เข้า Supabase + Discord
  if (req.method === 'POST' && parsedUrl.pathname === '/api/lost-found/claims') {
    const expectedSecret = process.env.WEBHOOK_SECRET;
    const providedSecret = req.headers['x-api-key'] || parsedUrl.searchParams.get('secret');
    if (expectedSecret && providedSecret !== expectedSecret) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized: Invalid API secret' }));
      return;
    }
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1e6) req.destroy();
    });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body);
        const currentYear = new Date().getFullYear();
        const claimCode = payload.claim_code || `CLM-${currentYear}-${Math.floor(1000 + Math.random() * 9000)}`;

        const newClaim = {
          claim_code: claimCode,
          category: payload.category || payload.item_category || 'อื่นๆ',
          item_type: payload.item_type || payload.type || payload.title || 'ไม่ระบุ',
          characteristics: payload.characteristics || payload.description || 'ไม่มีรายละเอียด',
          lost_location: payload.lost_location || payload.location || 'ไม่ระบุ',
          lost_date: payload.lost_date || new Date().toISOString().slice(0, 10),
          claimant_name: payload.claimant_name || payload.name || 'ไม่ประสงค์ออกนาม',
          claimant_class: payload.claimant_class || payload.class || '-',
          claimant_contact: payload.claimant_contact || payload.phone || payload.contact || '-',
          status: 'PENDING',
          created_at: new Date().toISOString()
        };

        // 1. บันทึกลง Supabase lost_claims
        await supabase.from('lost_claims').insert(newClaim).catch(err => console.warn('Supabase lost_claims insert error:', err.message));

        // 2. ส่งข้อความเข้า Discord #📦│แจ้งพบของหาย
        const targetGuild = client.guilds.cache.get(process.env.GUILD_ID) || client.guilds.cache.first();
        if (targetGuild) {
          const chLostFound = findChannel(targetGuild, '📦│แจ้งพบของหาย') || findChannel(targetGuild, 'แจ้งพบของหาย');
          if (chLostFound) {
            const embed = new EmbedBuilder()
              .setTitle(`🔔 [คำร้องแจ้งของหายใหม่!] รหัส: ${claimCode}`)
              .setDescription(
                `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
                `📦 **สิ่งของที่ทำหาย:** ${newClaim.item_type}\n` +
                `🏷️ **หมวดหมู่:** ${newClaim.category}\n` +
                `📍 **จุดที่คาดว่าทำหาย:** ${newClaim.lost_location}\n` +
                `📅 **วันที่ทำหาย:** ${newClaim.lost_date}\n` +
                `🔍 **ลักษณะเด่น / ตำหนิ:** ${newClaim.characteristics}\n` +
                `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
                `👤 **ผู้แจ้ง:** ${newClaim.claimant_name} (ชั้น ${newClaim.claimant_class})\n` +
                `📞 **ช่องทางติดต่อกลับ:** ${newClaim.claimant_contact}\n` +
                `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
                `⚡ *ตรวจสอบและสแกนจับคู่กับของในคลังได้ทันทีที่หน้า Web Dashboard*`
              )
              .setColor('#F39C12')
              .setFooter({ text: 'ระบบบริหารงานสารวัตรนักเรียน • โรงเรียนพระนารายณ์' })
              .setTimestamp();

            if (payload.photo_url && (payload.photo_url.startsWith('http://') || payload.photo_url.startsWith('https://'))) {
              embed.setImage(payload.photo_url);
            }

            const row = new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setLabel('🌐 เปิดดูคำร้องใน Web Dashboard')
                .setStyle(ButtonStyle.Link)
                .setURL(`${getWebDashboardUrl()}/lost-found`)
            );

            await chLostFound.send({
              content: '📢 **[แจ้งเตือนสารวัตรทุกนาย]** มีคำร้องแจ้งของตัวเองหายใหม่เข้ามาในระบบ!',
              embeds: [embed],
              components: [row]
            }).catch(e => console.warn('[BOT_API] Send lost claim message error:', e.message));
          }
        }

        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, claim_code: claimCode }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>SARAWAT PRANARAI BOT - Server Status</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
          .card { background: #1e293b; padding: 2.5rem; border-radius: 1rem; border: 1px solid #334155; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.5); max-width: 450px; }
          .status { display: inline-flex; align-items: center; gap: 0.5rem; background: #064e3b; color: #34d399; padding: 0.4rem 1rem; border-radius: 9999px; font-weight: bold; margin-bottom: 1.5rem; font-size: 0.9rem; }
          .dot { width: 10px; height: 10px; background: #10b981; border-radius: 50%; box-shadow: 0 0 10px #10b981; }
          h1 { margin: 0 0 0.5rem 0; font-size: 1.5rem; }
          p { color: #94a3b8; font-size: 0.95rem; margin: 0.3rem 0; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="status"><div class="dot"></div> BOT IS ONLINE 24/7</div>
          <h1>🛡️ สารวัตรนักเรียน โรงเรียนพระนารายณ์</h1>
          <p>🤖 บอท: <strong>${client.user ? client.user.tag : 'AI#1125'}</strong></p>
          <p>🌐 เซิร์ฟเวอร์: <strong>SARAWAT-PRANARAI</strong></p>
          <p>⏱️ Uptime: <strong>${Math.floor(process.uptime())} วินาที</strong></p>
          <p style="margin-top: 1.5rem; font-size: 0.8rem; color: #64748b;">Powered by Render.com + Discord.js v14 + Supabase</p>
        </div>
      </body>
    </html>
  `);
});

  return server;
}

module.exports = { createBotHttpServer };
