const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');

function createAttendanceSheets(ctx) {
  const { botRoot } = ctx;
  const { getAcademicPeriod, getWebDashboardUrl, getShiftLeader } = ctx;
  const { canonicalDutyDay, baseDutyDay, canonicalShiftCode, canonicalDutyId } = ctx.sharedCore;

let cachedSarawatLogoBase64 = null;
function getSarawatLogoBase64() {
  if (cachedSarawatLogoBase64) return cachedSarawatLogoBase64;
  const candidates = [
    path.join(botRoot, 'assets', 'logo_sm.jpg'),
    path.join(botRoot, 'web', 'public', 'assets', 'logo_sm.jpg'),
    path.join(botRoot, '..', 'assets', 'logo_sm.jpg'),
    path.join(botRoot, '..', 'web', 'public', 'assets', 'logo_sm.jpg'),
    path.join(botRoot, 'assets', 'logo.jpg'),
    path.join(botRoot, 'web', 'public', 'assets', 'logo.jpg'),
    path.join(botRoot, '..', 'web', 'public', 'assets', 'logo.jpg'),
    path.join(botRoot, '..', 'assets', 'logo.jpg')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        cachedSarawatLogoBase64 = `data:image/jpeg;base64,${fs.readFileSync(p).toString('base64')}`;
        return cachedSarawatLogoBase64;
      } catch (e) {}
    }
  }
  return '';
}

/**
 * ⚡ สร้าง QR Code เวกเตอร์ SVG ขนาด 20mm ฝังในไฟล์ HTML โดยตรง (ทำงานออฟไลน์ 100% ไม่ต้องใช้อินเทอร์เน็ต)
 */
function generateQRCodeSVG(text, sizeMm = 20) {
  try {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    let path = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (qr.modules.get(r, c)) {
          path += `M${c},${r}h1v1h-1z `;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${sizeMm}mm" height="${sizeMm}mm" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#ffffff"/><path fill="#000000" d="${path}"/></svg>`;
  } catch (err) {
    console.error('[QR-SVG-ERR]', err);
    return `<div style="width:${sizeMm}mm;height:${sizeMm}mm;border:1px solid #000;display:flex;align-items:center;justify-content:center;font-size:7pt;">QR ERR</div>`;
  }
}

function getEnglishDayName(dayCode) {
  const base = baseDutyDay(dayCode);
  switch (base) {
    case 'M': return 'MONDAY';
    case 'T': return 'TUESDAY';
    case 'W': return 'WEDNESDAY';
    case 'Th': return 'THURSDAY';
    case 'F': return 'FRIDAY';
    case 'S': return 'SPECIAL';
    default: return 'ATTENDANCE';
  }
}

function getAttendanceDates(dayCode, count = 12, qNumber = null, acadYear = null) {
  const period = getAcademicPeriod();
  const q = qNumber || period.quarter || 1;
  const y = acadYear || period.academicYear || 2569;
  const ceYear = y - 543;

  const dayIndexMap = { 'M': 0, 'T': 1, 'W': 2, 'Th': 3, 'F': 4, 'S': 0 };
  const baseDay = baseDutyDay(dayCode) || 'M';
  const offsetDays = dayIndexMap[baseDay] ?? 0;

  let baseMonday;
  if (q === 1) {
    baseMonday = new Date(ceYear, 10, 9); // เช่น 11/9 สำหรับ 2026
  } else if (q === 2) {
    baseMonday = new Date(new Date(ceYear, 10, 9).getTime() + 12 * 7 * 86400000);
  } else if (q === 3) {
    baseMonday = new Date(ceYear, 4, 18);
  } else {
    baseMonday = new Date(new Date(ceYear, 4, 18).getTime() + 12 * 7 * 86400000);
  }

  const start = new Date(baseMonday.getTime() + offsetDays * 86400000);
  const dates = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(start.getTime() + (i * 7) * 86400000);
    dates.push(`${d.getMonth() + 1}/${d.getDate()}`);
  }
  return dates;
}

// 📄 ฟังก์ชันสร้างใบหน้าปก A4 สำหรับชุดเอกสารสารวัตรเช็คชื่อ
function generateAttendanceCoverPageHTML(options) {
  const logoBase64 = options.logoBase64 || getSarawatLogoBase64();
  return `
  <section class="sheet-page cover-page" id="cover-page" style="width: 281mm; height: 196mm; min-height: 196mm; max-height: 196mm; padding: 10mm 12mm; margin: 0 auto 20px auto; background: #ffffff; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); border-radius: 4px; position: relative; display: flex; flex-direction: column; justify-content: space-between; page-break-after: always; break-after: page; page-break-inside: avoid; break-inside: avoid; overflow: hidden; box-sizing: border-box;">
    <!-- Double border inner box -->
    <div style="border: 3px double #1a5276; width: 100%; height: 100%; padding: 8mm 10mm; display: flex; flex-direction: column; justify-content: space-between; align-items: center; text-align: center; box-sizing: border-box; position: relative; background: radial-gradient(circle at center, #ffffff 60%, #f8fafc 100%);">
      
      <!-- Corner Accents -->
      <div style="position: absolute; top: 3mm; left: 3mm; width: 6mm; height: 6mm; border-top: 2px solid #1a5276; border-left: 2px solid #1a5276;"></div>
      <div style="position: absolute; top: 3mm; right: 3mm; width: 6mm; height: 6mm; border-top: 2px solid #1a5276; border-right: 2px solid #1a5276;"></div>
      <div style="position: absolute; bottom: 3mm; left: 3mm; width: 6mm; height: 6mm; border-bottom: 2px solid #1a5276; border-left: 2px solid #1a5276;"></div>
      <div style="position: absolute; bottom: 3mm; right: 3mm; width: 6mm; height: 6mm; border-bottom: 2px solid #1a5276; border-right: 2px solid #1a5276;"></div>

      <!-- Header Section -->
      <div style="width: 100%; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 3.5mm;">
        <div style="font-size: 13pt; font-weight: 700; color: #1e3a8a; letter-spacing: 0.5px;">กลุ่มงานกิจการนักเรียน • ฝ่ายสารวัตรนักเรียน</div>
        <div style="font-size: 10.5pt; font-weight: 600; color: #475569; margin-top: 1.5px;">โรงเรียนพระนารายณ์ • สำนักงานเขตพื้นที่การศึกษามัธยมศึกษาลพบุรี</div>
      </div>

      <!-- Center Logo & Title Section -->
      <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; margin: auto 0;">
        <!-- โลโก้สารวัตรแปะตรงกลาง -->
        <div style="width: 52mm; height: 52mm; border-radius: 50%; border: 3px solid #1a5276; box-shadow: 0 8px 20px rgba(26,82,118,0.22); background-image: url('${logoBase64}'); background-size: cover; background-repeat: no-repeat; background-position: center; margin-bottom: 5mm; background-color: #ffffff;"></div>

        <!-- ข้อความใต้โลโก้: สารวัตรเช็คชื่อ -->
        <div style="font-size: 32pt; font-weight: 800; color: #0f172a; letter-spacing: 2px; line-height: 1.15;">
          สารวัตรเช็คชื่อ
        </div>
        <div style="font-size: 14pt; font-weight: 700; color: #1e3a8a; margin-top: 2.5mm; letter-spacing: 0.5px;">
          ${options.subtitle || 'สมุดบันทึกการมาปฏิบัติหน้าที่ประจำจุด • 12 สัปดาห์'}
        </div>

        <!-- Info Box -->
        <div style="margin-top: 6mm; background: #ffffff; border: 1.5px solid #cbd5e1; border-radius: 8px; padding: 3.5mm 18mm; display: inline-flex; flex-direction: column; gap: 3px; box-shadow: 0 2px 6px rgba(0,0,0,0.04);">
          <div style="font-size: 11pt; font-weight: 700; color: #0f172a;">
            ${options.periodText || 'ไตรมาสที่ 1 (พ.ย. - ม.ค.) • ปีการศึกษา 2569'}
          </div>
          <div style="font-size: 10pt; color: #475569; font-weight: 600;">
            ${options.shiftText || 'รวมทุกรอบผลัดเวรปฏิบัติหน้าที่ (วันจันทร์ - วันศุกร์)'}
          </div>
          ${options.leadInfo ? `<div style="font-size: 9pt; color: #334155; border-top: 1px dashed #cbd5e1; padding-top: 2px; margin-top: 2px;">${options.leadInfo}</div>` : ''}
        </div>
      </div>

      <!-- Footer Section -->
      <div style="width: 100%; border-top: 1.5px solid #cbd5e1; padding-top: 3mm; display: flex; justify-content: space-between; align-items: center; font-size: 8pt; color: #64748b; font-family: monospace;">
        <span>SARAWAT PRANARAI COMMAND OS // ATTENDANCE DOSSIER</span>
        <span>• OFFICIAL RECORD COVER •</span>
        <span>ACADEMIC YEAR ${options.academicYear || '2569'}</span>
      </div>

    </div>
  </section>
  `;
}

/**
 * 🔢 ดึงข้อมูลสำหรับจัดเรียงสารวัตรตาม ระดับชั้น (ม.4 -> ม.5 -> ม.6) -> ห้อง (1 -> เรื่อยๆ) -> เลขที่ (1 -> เรื่อยๆ)
 */
function getMemberSortKey(member) {
  if (!member) return { grade: 99, room: 99, studentNo: 999 };
  const rawGc = String(member.grade_class || member.class_room || '').trim();
  const gcMatch = rawGc.match(/(?:ม\.?\s*)?(\d+)\s*[/.-]\s*(\d+)/i);
  const grade = gcMatch ? parseInt(gcMatch[1], 10) : 99;
  const room = gcMatch ? parseInt(gcMatch[2], 10) : 99;

  let studentNo = 999;
  if (member.student_no !== null && member.student_no !== undefined && member.student_no !== '') {
    const parsedNo = parseInt(String(member.student_no).replace(/\D/g, ''), 10);
    if (!isNaN(parsedNo)) studentNo = parsedNo;
  }
  if (studentNo === 999) {
    const noMatch = rawGc.match(/\((\d+)\)/);
    if (noMatch) studentNo = parseInt(noMatch[1], 10);
  }
  return { grade, room, studentNo };
}

/**
 * 📋 จัดเรียงรายชื่อสารวัตรในตารางเช็คชื่อให้เป็นระเบียบสวยงาม:
 * 1. ระดับชั้น (ม.4 -> ม.5 -> ม.6)
 * 2. ห้อง (1, 2, 3...)
 * 3. เลขที่ (1, 2, 3...)
 */
function sortMembersByGradeRoomNumber(members) {
  if (!Array.isArray(members)) return [];
  return [...members].sort((a, b) => {
    const keyA = getMemberSortKey(a);
    const keyB = getMemberSortKey(b);
    if (keyA.grade !== keyB.grade) return keyA.grade - keyB.grade;
    if (keyA.room !== keyB.room) return keyA.room - keyB.room;
    if (keyA.studentNo !== keyB.studentNo) return keyA.studentNo - keyB.studentNo;
    return String(a.duty_id || '').localeCompare(String(b.duty_id || ''));
  });
}

// ฟังก์ชันสร้างหน้าเว็บใบเช็คชื่อ A4 มาตรฐาน พร้อมระบุชื่อหัวหน้า/รองหัวหน้าบนหัวกระดาษ (OMR + Vision Anchor ฉบับปรับปรุง 11 ข้อ)
function generateAttendanceSheetHTML(dayCode, dayName, members, leadershipAssignments = []) {
  const period = getAcademicPeriod();
  const head = getShiftLeader(members, leadershipAssignments, dayCode, 'HEAD');
  const deputy = getShiftLeader(members, leadershipAssignments, dayCode, 'DEPUTY');

  const headText = head ? `[${head.duty_id || '-'}] ${head.nickname || '-'} (${head.first_name || ''} ${head.last_name || ''})` : 'ยังไม่ได้แต่งตั้ง';
  const deputyText = deputy ? `[${deputy.duty_id || '-'}] ${deputy.nickname || '-'} (${deputy.first_name || ''} ${deputy.last_name || ''})` : 'ยังไม่ได้แต่งตั้ง';
  const logoBase64 = getSarawatLogoBase64();
  const englishDay = getEnglishDayName(dayCode);
  const isSpecial = dayCode === 'S';
  const dates = getAttendanceDates(dayCode, 12, period.quarter, period.academicYear);

  const coverPageHtml = generateAttendanceCoverPageHTML({
    logoBase64,
    subtitle: `สมุดบันทึกการมาปฏิบัติหน้าที่ประจำจุด • เวร${dayName} (${dayCode})`,
    periodText: `${period.fullLabel}`,
    shiftText: `เวร${dayName} (${dayCode}) • จำนวนสารวัตร ${members.length} นาย`,
    leadInfo: headText !== 'ยังไม่ได้แต่งตั้ง' ? `หัวหน้าเวร: ${headText}` : 'โรงเรียนพระนารายณ์ • อ.เมือง จ.ลพบุรี',
    academicYear: period.academicYear
  });

  const tableColspanHeader = isSpecial 
    ? 'บันทึกการมาปฏิบัติหน้าที่ (สัปดาห์ที่ 1 ถึง 12)' 
    : 'บันทึกการมาปฏิบัติหน้าที่ (เดือน/วัน)';
  const dateHeaders = dates.map((d, idx) => 
    `<th class="date-header" style="width: 12.5mm; font-size: 7.5pt; font-weight: 700;" title="สัปดาห์ที่ ${idx + 1}: ${d}">${d}</th>`
  ).join('');

  const isSpecialShift = baseDutyDay(dayCode) === 'S';
  const legendNote = isSpecialShift
    ? '* ขีดนับการปฏิบัติหน้าที่รายวันในช่องสี่เหลี่ยม [卌] = มาครบ 5 วัน/สัปดาห์ | การลาเวรให้แจ้งผ่านระบบ Discord *'
    : '* ฝนดำในวงกลม [○] (ม) = มาปฏิบัติหน้าที่ | ช่องว่าง = มาสาย (ส) | การลาเวรให้แจ้งผ่านระบบ Discord *';

  let rows = '';
  if (members.length > 0) {
    const sortedMembers = sortMembersByGradeRoomNumber(members);
    rows = sortedMembers.map(m => {
      const assignment = (leadershipAssignments || []).find(a => a.member_id === m.id && canonicalShiftCode(a.shift_code) === dayCode);
      const roleTag = assignment?.position === 'HEAD'
        ? ' <span style="color: #b91c1c; font-weight: bold; font-size: 7.5pt;">(หัวหน้า)</span>' 
        : (assignment?.position === 'DEPUTY' ? ' <span style="color: #0284c7; font-weight: bold; font-size: 7.5pt;">(รอง)</span>' : '');

      const dateCells = dates.map((dStr, wIdx) => {
        if (isSpecialShift) {
          return `
            <td style="width: 12.5mm; height: 8mm; padding: 0; text-align: center; vertical-align: middle; background-color: #ffffff;">
            </td>
          `;
        }
        return `
          <td style="width: 12.5mm; height: 8mm; padding: 0; text-align: center; vertical-align: middle;">
            <div class="omr-circle" data-duty="${m.duty_id || ''}" data-col="${wIdx}" onclick="this.classList.toggle('marked-present')" title="${m.duty_id || ''} วันที่ ${dStr}: ฝนดำเมื่อมาปฏิบัติหน้าที่ (ม)">
              ม
            </div>
          </td>
        `;
      }).join('');

      return `
        <tr style="height: 8mm;">
          <td style="font-size: 8pt; font-weight: 600; text-align: center;">${m.grade_class || '-'} (${m.student_no || '-'})` + '</td>' + `
          <td style="font-weight: 700; color: #1a5276; white-space: nowrap; text-align: center;">${m.nickname || '-'}${roleTag}</td>
          <td style="text-align: left; padding-left: 3mm; white-space: nowrap;">${m.first_name || ''} ${m.last_name || ''}</td>
          <td style="font-weight: 700; color: #d97706; font-size: 8.5pt; text-align: center;">${m.duty_id || '-'}</td>
          ${dateCells}
          <td style="font-size: 7.5pt; color: #64748b; text-align: center;">${m.post || '-'}</td>
        </tr>
      `;
    }).join('');
  } else {
    const emptyCells = dates.map(() => `
      <td style="width: 12.5mm; height: 8mm; padding: 0; text-align: center; color: #cbd5e1; font-size: 8pt; vertical-align: middle;">-</td>
    `).join('');
    rows = Array.from({ length: 3 }).map(() => `
      <tr style="height: 8mm;">
        <td style="text-align: center; color: #94a3b8;">-</td>
        <td style="text-align: center; color: #94a3b8;">-</td>
        <td style="text-align: center; color: #94a3b8;">(ว่าง)</td>
        <td style="text-align: center; color: #94a3b8;">-</td>
        ${emptyCells}
        <td style="text-align: center; color: #94a3b8;">-</td>
      </tr>
    `).join('');
  }

  const qrPayload = `${getWebDashboardUrl()}/attendance-scan?shift=${dayCode}`;
  const qrSvg = generateQRCodeSVG(qrPayload, 20);

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <title>ใบเช็คชื่อ - ${dayName} (${dayCode})</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Sarabun:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;1,400&display=swap" rel="stylesheet">
  <style>
    @page {
      size: A4 landscape;
      margin: 6mm 8mm;
    }
    * {
      box-sizing: border-box !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: 'Sarabun', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;
      margin: 0;
      padding: 10px;
      color: #0f172a;
      font-size: 13px;
      background: #f1f5f9;
    }
    .sheet-page {
      width: 281mm;
      height: 196mm;
      min-height: 196mm;
      max-height: 196mm;
      padding: 4mm 5mm;
      margin: 0 auto;
      background: #ffffff;
      box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1);
      border-radius: 4px;
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      page-break-after: always;
      break-after: page;
      page-break-inside: avoid;
      break-inside: avoid;
      overflow: hidden;
    }

    /* 4 Corner Fiducial Markers: 8mm Solid Squares with TL orientation white dot */
    .fiducial-marker {
      position: absolute;
      width: 8mm;
      height: 8mm;
      background: #000000;
      pointer-events: none;
      box-sizing: border-box;
      z-index: 20;
    }
    .fiducial-tl { top: 4mm; left: 4mm; }
    .fiducial-tl::after {
      content: '';
      position: absolute;
      top: 50%;
      left: 50%;
      width: 2.6mm;
      height: 2.6mm;
      background: #ffffff;
      border-radius: 50%;
      transform: translate(-50%, -50%);
    }
    .fiducial-tr { top: 4mm; right: 4mm; }
    .fiducial-bl { bottom: 4mm; left: 4mm; }
    .fiducial-br { bottom: 4mm; right: 4mm; }

    /* ป้ายเวรประจำวัน (เว้นระยะปลอดภัย ไม่ทับหมุดมุมขวาบน 8mm) */
    .sheet-corner-tag {
      position: absolute;
      top: 4.5mm;
      right: 18mm;
      text-align: right;
      border: 1.5px solid #1a5276;
      border-radius: 4px;
      padding: 2px 8px;
      background-color: #f8fafc;
      box-shadow: 0 1px 3px rgba(0,0,0,0.05);
      line-height: 1.1;
      z-index: 10;
    }
    .sheet-corner-tag .tag-english {
      font-size: 13pt;
      font-weight: 700;
      color: #1a5276;
      letter-spacing: 0.5px;
    }
    .sheet-corner-tag .tag-code {
      font-size: 8.5pt;
      font-weight: 700;
      color: #d35400;
    }

    /* โลโก้สารวัตรแบบฝังเดี่ยวใน CSS ครั้งเดียว ไม่ซ้ำซ้อน 5 ชุด */
    .sarawat-logo-mark {
      width: 13mm;
      height: 13mm;
      border-radius: 50%;
      border: 1px solid #1a5276;
      background-image: url('${logoBase64}');
      background-size: contain;
      background-repeat: no-repeat;
      background-position: center;
      display: inline-block;
      vertical-align: middle;
    }

    /* ตารางล็อกขนาดเป็น mm เพื่อให้ตำแหน่งตรงกันทุกเครื่อง */
    .attendance-table-wrapper {
      position: relative;
      margin-top: 2mm;
      display: flex;
      justify-content: center;
    }
    table.attendance-table {
      width: 268mm;
      max-width: 268mm;
      border-collapse: collapse;
      border: 1.5px solid #0f172a;
      table-layout: fixed;
      font-size: 8.5pt;
      background: #ffffff;
    }
    table.attendance-table th, table.attendance-table td {
      border: 1px solid #475569;
      padding: 0;
      text-align: center;
      vertical-align: middle;
      box-sizing: border-box;
    }
    table.attendance-table th {
      background-color: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
    }
    table.attendance-table th.col-room { width: 18mm; }
    table.attendance-table th.col-nick { width: 22mm; }
    table.attendance-table th.col-name { width: 48mm; text-align: left; padding-left: 3mm; }
    table.attendance-table th.col-id { width: 16mm; }
    table.attendance-table th.date-header {
      width: 12.5mm;
      font-size: 7.5pt;
      font-weight: 700;
      background-color: #e2e8f0;
    }
    table.attendance-table th.col-note { width: 14mm; }

    /* วงกลม OMR ขนาด 4.2mm ขอบเข้มชัดเจน */
    .omr-circle {
      width: 4.2mm;
      height: 4.2mm;
      border: 0.5mm solid #1e293b;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 6.5pt;
      font-weight: 600;
      color: #64748b;
      cursor: pointer;
      user-select: none;
      background: #ffffff;
      margin: 0 auto;
      box-sizing: border-box;
      transition: all 0.12s ease;
    }
    .omr-circle:hover {
      border-color: #0f172a;
      box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.3);
    }
    .omr-circle.marked-present {
      background-color: #0f172a !important;
      color: #ffffff !important;
      border-color: #0f172a !important;
    }

    .signatures-row {
      display: flex;
      justify-content: space-around;
      margin-top: 3mm;
      font-size: 8.5pt;
      color: #1e293b;
      text-align: center;
    }

    .nav-bar {
      width: 281mm;
      margin: 0 auto 10px auto;
      background: #1e293b;
      color: white;
      padding: 8px 16px;
      border-radius: 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      box-shadow: 0 2px 4px rgba(0,0,0,0.15);
    }
    .btn-print {
      background-color: #27ae60;
      color: white;
      border: none;
      padding: 7px 14px;
      font-size: 13px;
      font-weight: bold;
      border-radius: 4px;
      cursor: pointer;
    }
    .btn-print:hover {
      background-color: #219653;
    }

    @media print {
      body {
        background: transparent !important;
        padding: 0 !important;
        margin: 0 !important;
      }
      .sheet-page {
        box-shadow: none !important;
        margin: 0 !important;
        border-radius: 0 !important;
        width: 100% !important;
        height: 196mm !important;
        min-height: 196mm !important;
        max-height: 196mm !important;
      }
      .no-print {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="nav-bar no-print">
    <div style="font-weight: bold; font-size: 14px;">
      สารวัตรเช็คชื่อ - ${dayName} (${dayCode})
    </div>
    <div style="display: flex; gap: 8px;">
      <a href="#cover-page" class="nav-btn" style="color: #cbd5e1; text-decoration: none; padding: 6px 12px; border-radius: 4px; background: #334155; font-size: 12px;">หน้าปก</a>
      <a href="#sheet-single" class="nav-btn" style="color: #cbd5e1; text-decoration: none; padding: 6px 12px; border-radius: 4px; background: #334155; font-size: 12px;">ตารางเช็คชื่อ</a>
      <button class="btn-print" onclick="window.print()">สั่งพิมพ์เอกสารนี้ (Print A4)</button>
    </div>
  </div>

  ${coverPageHtml}

  <section class="sheet-page" id="sheet-single">
    <!-- 4 Corner Fiducial Markers: 8mm Solid Squares with TL orientation white dot -->
    <div class="fiducial-marker fiducial-tl"></div>
    <div class="fiducial-marker fiducial-tr"></div>
    <div class="fiducial-marker fiducial-bl"></div>
    <div class="fiducial-marker fiducial-br"></div>

    <!-- Sheet Corner Tag (Safe Distance from TR Fiducial) -->
    <div class="sheet-corner-tag">
      <div class="tag-english">${englishDay}</div>
      <div class="tag-code">[${dayCode}]</div>
    </div>

    <!-- Content Container -->
    <div>
      <!-- Header Section -->
      <div style="text-align: center; margin-bottom: 2mm; padding-right: 30mm; padding-left: 10mm;">
        <div style="display: flex; align-items: center; justify-content: center; gap: 10px;">
          <div class="sarawat-logo-mark"></div>
          <div>
            <div style="font-size: 16pt; font-weight: 700; color: #0f172a; margin: 0; line-height: 1.1;">
              ใบเช็คชื่อ
            </div>
            <div style="font-size: 9pt; color: #1e3a8a; font-weight: 600; margin-top: 1px;">
              กลุ่มงานกิจการนักเรียน • ฝ่ายสารวัตรนักเรียน
            </div>
            <div style="font-size: 8pt; color: #475569;">
              โรงเรียนพระนารายณ์ • ${period.fullLabel}
            </div>
          </div>
        </div>
      </div>

      <!-- Leadership Bar -->
      <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 2.5px 12px; border-radius: 4px; margin-bottom: 2mm; display: flex; justify-content: space-around; font-size: 8.5pt;">
        <span><strong>หัวหน้าเวร:</strong> ${headText}</span>
        <span><strong>รองหัวหน้าเวร:</strong> ${deputyText}</span>
      </div>

      <!-- Meta Line & Machine QR Code Anchor -->
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2mm; font-size: 8.5pt; color: #334155;">
        <div>
          <span><strong>รอบเวร:</strong> ${dayName} (${dayCode})</span>
          <span style="margin-left: 14px;"><strong>จำนวนสมาชิกในเวร:</strong> ${members.length} นาย</span>
          <span style="margin-left: 14px; color: #047857; font-size: 8pt; font-weight: 600;">${legendNote}</span>
        </div>

        <!-- Machine QR Session Anchor (Offline Embedded SVG 20mm) -->
        <div style="display: flex; align-items: center; gap: 8px;">
          <div style="font-size: 7.5pt; text-align: right; line-height: 1.25; color: #475569;">
            <span style="font-weight: 700; color: #047857;">📷 สแกนส่งตรวจ AI</span><br>
            <span style="font-weight: 700; color: #0f172a;">FORM: ATT-Q${period.quarter}-${dayCode}</span><br>
            <span>REV: ${period.academicYear} • 12 WEEKS</span>
          </div>
          <div style="border: 1px solid #0f172a; padding: 0.8mm; background: #ffffff; border-radius: 2px; width: 21.6mm; height: 21.6mm; display: flex; align-items: center; justify-content: center; box-sizing: border-box;">
            ${qrSvg}
          </div>
        </div>
      </div>

      <!-- 12-WEEK QUARTER ATTENDANCE TABLE (LOCKED MM DIMENSIONS) -->
      <div class="attendance-table-wrapper">
        <table class="attendance-table">
          <thead>
            <tr style="height: 6mm;">
              <th rowspan="2" class="col-room">ห้อง/เลขที่</th>
              <th rowspan="2" class="col-nick">ชื่อเล่น</th>
              <th rowspan="2" class="col-name">ชื่อ - สกุลจริง</th>
              <th rowspan="2" class="col-id">รหัสประจำตัว</th>
              <th colspan="12" style="background-color: #f1f5f9; font-weight: bold;">${tableColspanHeader}</th>
              <th rowspan="2" class="col-note">หมายเหตุ</th>
            </tr>
            <tr style="height: 5.5mm;">
              ${dateHeaders}
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
      </div>
    </div>

    <!-- Signatures Row & Professional Metadata Footer -->
    <div style="margin-top: 3mm;">
      <div class="signatures-row">
        <div>
          <div>ลงชื่อ..................................................................</div>
          <div style="margin-top: 2px;">( ${head ? `${head.first_name} ${head.last_name}` : '......................................................'} )<br>หัวหน้า${dayName}</div>
        </div>
        <div>
          <div>ลงชื่อ..................................................................</div>
          <div style="margin-top: 2px;">( ...................................................... )<br>ประธานสารวัตรนักเรียน</div>
        </div>
        <div>
          <div>ลงชื่อ..................................................................</div>
          <div style="margin-top: 2px;">( ...................................................... )<br>ครูหัวหน้าสารวัตรนักเรียน</div>
        </div>
      </div>

      <!-- Footer Real Machine Stamp -->
      <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #cbd5e1; padding-top: 2.5mm; margin-top: 3mm; font-size: 7pt; color: #64748b;">
        <span>SARAWAT PRANARAI COMMAND OS // 12-WEEK ATTENDANCE SYSTEM</span>
        <span>PAGE 1 OF 1 • A4 LANDSCAPE (297 x 210 mm)</span>
        <span>DOC REF: ATT-Q${period.quarter}-${dayCode}-${period.academicYear}</span>
      </div>
    </div>
  </section>
</body>
</html>`;
}

function generateCombinedAttendanceSheetHTML(allMembers, leadershipAssignments = []) {
  const period = getAcademicPeriod();
  const logoBase64 = getSarawatLogoBase64();

  const coverPageHtml = generateAttendanceCoverPageHTML({
    logoBase64,
    subtitle: 'สมุดบันทึกการมาปฏิบัติหน้าที่ประจำจุด • รวม 6 ผลัด (วันจันทร์ - วันศุกร์ และเวรพิเศษ S)',
    periodText: `${period.fullLabel}`,
    shiftText: `รวม 6 ผลัดเวรปฏิบัติหน้าที่ • กำลังพลทั้งหมด ${allMembers.length} นาย`,
    leadInfo: 'กลุ่มงานกิจการนักเรียน • ฝ่ายสารวัตรนักเรียน โรงเรียนพระนารายณ์',
    academicYear: period.academicYear
  });

  const shifts = [
    { code: 'M', name: 'เวรวันจันทร์' },
    { code: 'T', name: 'เวรวันอังคาร' },
    { code: 'W', name: 'เวรวันพุธ' },
    { code: 'Th', name: 'เวรวันพฤหัสบดี' },
    { code: 'F', name: 'เวรวันศุกร์' },
    { code: 'S', name: 'เวรพิเศษ' }
  ];

  const sectionsHtml = shifts.map(shift => {
    const shiftMembers = allMembers.filter(m => {
      const memberDay = canonicalDutyDay(m.duty_day);
      if (shift.code === 'S') return memberDay === 'S' || (memberDay && memberDay.endsWith('S'));
      const combinedCode = shift.code === 'Th' ? 'ThS' : `${shift.code}S`;
      return memberDay === shift.code || memberDay === combinedCode;
    });

    const head = getShiftLeader(shiftMembers, leadershipAssignments, shift.code, 'HEAD');
    const deputy = getShiftLeader(shiftMembers, leadershipAssignments, shift.code, 'DEPUTY');

    const headText = head ? `[${head.duty_id || '-'}] ${head.nickname || '-'} (${head.first_name || ''} ${head.last_name || ''})` : 'ยังไม่ได้แต่งตั้ง';
    const deputyText = deputy ? `[${deputy.duty_id || '-'}] ${deputy.nickname || '-'} (${deputy.first_name || ''} ${deputy.last_name || ''})` : 'ยังไม่ได้แต่งตั้ง';
    const englishDay = getEnglishDayName(shift.code);
    const isSpecial = shift.code === 'S';
    const dates = getAttendanceDates(shift.code, 12, period.quarter, period.academicYear);

    const legendNote = isSpecial
      ? '* ขีดนับการปฏิบัติหน้าที่รายวันในช่องสี่เหลี่ยม [卌] = มาครบ 5 วัน/สัปดาห์ | การลาเวรให้แจ้งผ่านระบบ Discord *'
      : '* ฝนดำในวงกลม [○] (ม) = มาปฏิบัติหน้าที่ | ช่องว่าง = มาสาย (ส) | การลาเวรให้แจ้งผ่านระบบ Discord *';

    const tableColspanHeader = isSpecial 
      ? 'บันทึกการมาปฏิบัติหน้าที่ (สัปดาห์ที่ 1 ถึง 12)' 
      : 'บันทึกการมาปฏิบัติหน้าที่ (เดือน/วัน)';
    const dateHeaders = dates.map((d, idx) => 
      `<th class="date-header" style="width: 12.5mm; font-size: 7.5pt; font-weight: 700;" title="สัปดาห์ที่ ${idx + 1}: ${d}">${d}</th>`
    ).join('');

    let rows = '';
    if (shiftMembers.length > 0) {
      const sortedShiftMembers = sortMembersByGradeRoomNumber(shiftMembers);
      rows = sortedShiftMembers.map(m => {
        const assignment = (leadershipAssignments || []).find(a => a.member_id === m.id && canonicalShiftCode(a.shift_code) === shift.code);
        const roleTag = assignment?.position === 'HEAD'
          ? ' <span style="color: #b91c1c; font-weight: bold; font-size: 7.5pt;">(หัวหน้า)</span>' 
          : (assignment?.position === 'DEPUTY' ? ' <span style="color: #0284c7; font-weight: bold; font-size: 7.5pt;">(รอง)</span>' : '');

        const dateCells = dates.map((dStr, wIdx) => {
          if (isSpecial) {
            return `
              <td style="width: 12.5mm; height: 8mm; padding: 0; text-align: center; vertical-align: middle; background-color: #ffffff;">
              </td>
            `;
          }
          return `
            <td style="width: 12.5mm; height: 8mm; padding: 0; text-align: center; vertical-align: middle;">
              <div class="omr-circle" data-duty="${m.duty_id || ''}" data-col="${wIdx}" onclick="this.classList.toggle('marked-present')" title="${m.duty_id || ''} วันที่ ${dStr}: ฝนดำเมื่อมาปฏิบัติหน้าที่ (ม)">
                ม
              </div>
            </td>
          `;
        }).join('');

        return `
          <tr style="height: 8mm;">
            <td style="font-size: 8pt; font-weight: 600; text-align: center;">${m.grade_class || '-'} (${m.student_no || '-'})` + '</td>' + `
            <td style="font-weight: 700; color: #1a5276; white-space: nowrap; text-align: center;">${m.nickname || '-'}${roleTag}</td>
            <td style="text-align: left; padding-left: 3mm; white-space: nowrap;">${m.first_name || ''} ${m.last_name || ''}</td>
            <td style="font-weight: 700; color: #d97706; font-size: 8.5pt; text-align: center;">${m.duty_id || '-'}</td>
            ${dateCells}
            <td style="font-size: 7.5pt; color: #64748b; text-align: center;">${m.post || '-'}</td>
          </tr>
        `;
      }).join('');
    } else {
      const emptyCells = dates.map(() => `
        <td style="width: 12.5mm; height: 8mm; padding: 0; text-align: center; color: #cbd5e1; font-size: 8pt; vertical-align: middle;">-</td>
      `).join('');
      rows = Array.from({ length: 3 }).map(() => `
        <tr style="height: 8mm;">
          <td style="text-align: center; color: #94a3b8;">-</td>
          <td style="text-align: center; color: #94a3b8;">-</td>
          <td style="text-align: center; color: #94a3b8;">(ว่าง)</td>
          <td style="text-align: center; color: #94a3b8;">-</td>
          ${emptyCells}
          <td style="text-align: center; color: #94a3b8;">-</td>
        </tr>
      `).join('');
    }

    const qrPayload = `${getWebDashboardUrl()}/attendance-scan?shift=${shift.code}`;
    const qrSvg = generateQRCodeSVG(qrPayload, 20);

    return `
      <section class="sheet-page" id="shift-${shift.code}">
        <!-- 4 Corner Fiducial Markers: 8mm Solid Squares with TL orientation white dot -->
        <div class="fiducial-marker fiducial-tl"></div>
        <div class="fiducial-marker fiducial-tr"></div>
        <div class="fiducial-marker fiducial-bl"></div>
        <div class="fiducial-marker fiducial-br"></div>

        <!-- Sheet Corner Tag (Safe Distance from TR Fiducial) -->
        <div class="sheet-corner-tag">
          <div class="tag-english">${englishDay}</div>
          <div class="tag-code">[${shift.code}]</div>
        </div>

        <!-- Content Container -->
        <div>
          <!-- Header Section -->
          <div style="text-align: center; margin-bottom: 2mm; padding-right: 30mm; padding-left: 10mm;">
            <div style="display: flex; align-items: center; justify-content: center; gap: 10px;">
              <div class="sarawat-logo-mark"></div>
              <div>
                <div style="font-size: 16pt; font-weight: 700; color: #0f172a; margin: 0; line-height: 1.1;">
                  ใบเช็คชื่อ
                </div>
                <div style="font-size: 9pt; color: #1e3a8a; font-weight: 600; margin-top: 1px;">
                  กลุ่มงานกิจการนักเรียน • ฝ่ายสารวัตรนักเรียน
                </div>
                <div style="font-size: 8pt; color: #475569;">
                  โรงเรียนพระนารายณ์ • ${period.fullLabel}
                </div>
              </div>
            </div>
          </div>

          <!-- Leadership Bar -->
          <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 2.5px 12px; border-radius: 4px; margin-bottom: 2mm; display: flex; justify-content: space-around; font-size: 8.5pt;">
            <span><strong>หัวหน้าเวร:</strong> ${headText}</span>
            <span><strong>รองหัวหน้าเวร:</strong> ${deputyText}</span>
          </div>

          <!-- Meta Line & Machine QR Code Anchor -->
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2mm; font-size: 8.5pt; color: #334155;">
            <div>
              <span><strong>รอบเวร:</strong> ${shift.name} (${shift.code})</span>
              <span style="margin-left: 14px;"><strong>จำนวนสมาชิกในเวร:</strong> ${shiftMembers.length} นาย</span>
              <span style="margin-left: 14px; color: #047857; font-size: 8pt; font-weight: 600;">${legendNote}</span>
            </div>

            <!-- Machine QR Session Anchor (Offline Embedded SVG 20mm) -->
            <div style="display: flex; align-items: center; gap: 8px;">
              <div style="font-size: 7.5pt; text-align: right; line-height: 1.25; color: #475569;">
                <span style="font-weight: 700; color: #047857;">📷 สแกนส่งตรวจ AI</span><br>
                <span style="font-weight: 700; color: #0f172a;">FORM: ATT-Q${period.quarter}-${shift.code}</span><br>
                <span>REV: ${period.academicYear} • 12 WEEKS</span>
              </div>
              <div style="border: 1px solid #0f172a; padding: 0.8mm; background: #ffffff; border-radius: 2px; width: 21.6mm; height: 21.6mm; display: flex; align-items: center; justify-content: center; box-sizing: border-box;">
                ${qrSvg}
              </div>
            </div>
          </div>

          <!-- 12-WEEK QUARTER ATTENDANCE TABLE (LOCKED MM DIMENSIONS) -->
          <div class="attendance-table-wrapper">
            <table class="attendance-table">
              <thead>
                <tr style="height: 6mm;">
                  <th rowspan="2" class="col-room">ห้อง/เลขที่</th>
                  <th rowspan="2" class="col-nick">ชื่อเล่น</th>
                  <th rowspan="2" class="col-name">ชื่อ - สกุลจริง</th>
                  <th rowspan="2" class="col-id">รหัสประจำตัว</th>
                  <th colspan="12" style="background-color: #f1f5f9; font-weight: bold;">${tableColspanHeader}</th>
                  <th rowspan="2" class="col-note">หมายเหตุ</th>
                </tr>
                <tr style="height: 5.5mm;">
                  ${dateHeaders}
                </tr>
              </thead>
              <tbody>
                ${rows}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Signatures Row & Professional Metadata Footer -->
        <div style="margin-top: 3mm;">
          <div class="signatures-row">
            <div>
              <div>ลงชื่อ..................................................................</div>
              <div style="margin-top: 2px;">( ${head ? `${head.first_name} ${head.last_name}` : '......................................................'} )<br>หัวหน้า${shift.name}</div>
            </div>
            <div>
              <div>ลงชื่อ..................................................................</div>
              <div style="margin-top: 2px;">( ...................................................... )<br>ประธานสารวัตรนักเรียน</div>
            </div>
            <div>
              <div>ลงชื่อ..................................................................</div>
              <div style="margin-top: 2px;">( ...................................................... )<br>ครูหัวหน้าสารวัตรนักเรียน</div>
            </div>
          </div>

          <!-- Footer Real Machine Stamp -->
          <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #cbd5e1; padding-top: 2.5mm; margin-top: 3mm; font-size: 7pt; color: #64748b;">
            <span>SARAWAT PRANARAI COMMAND OS // 12-WEEK ATTENDANCE SYSTEM</span>
            <span>PAGE 1 OF 1 • A4 LANDSCAPE (297 x 210 mm)</span>
            <span>DOC REF: ATT-Q${period.quarter}-${shift.code}-${period.academicYear}</span>
          </div>
        </div>
      </section>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <title>ใบเช็คชื่อ - รวมทุกรอบเวร (M, T, W, Th, F)</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Sarabun:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;1,400&display=swap" rel="stylesheet">
  <style>
    @page {
      size: A4 landscape;
      margin: 6mm 8mm;
    }
    * {
      box-sizing: border-box !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: 'Sarabun', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;
      margin: 0;
      padding: 10px;
      color: #0f172a;
      font-size: 13px;
      background: #f1f5f9;
    }
    .sheet-page {
      width: 281mm;
      height: 196mm;
      min-height: 196mm;
      max-height: 196mm;
      padding: 4mm 5mm;
      margin: 0 auto 20px auto;
      background: #ffffff;
      box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1);
      border-radius: 4px;
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      page-break-after: always;
      break-after: page;
      page-break-inside: avoid;
      break-inside: avoid;
      overflow: hidden;
    }
    .sheet-page:last-child {
      page-break-after: auto;
      break-after: auto;
      margin-bottom: 0;
    }
    @media print {
      body {
        padding: 0 !important;
        margin: 0 !important;
        background: transparent !important;
      }
      .sheet-page {
        margin: 0 !important;
        box-shadow: none !important;
        border-radius: 0 !important;
      }
    }

    /* 4 Corner Fiducial Markers: 8mm Solid Squares with TL orientation white dot */
    .fiducial-marker {
      position: absolute;
      width: 8mm;
      height: 8mm;
      background: #000000;
      pointer-events: none;
      box-sizing: border-box;
      z-index: 20;
    }
    .fiducial-tl { top: 4mm; left: 4mm; }
    .fiducial-tl::after {
      content: '';
      position: absolute;
      top: 50%;
      left: 50%;
      width: 2.6mm;
      height: 2.6mm;
      background: #ffffff;
      border-radius: 50%;
      transform: translate(-50%, -50%);
    }
    .fiducial-tr { top: 4mm; right: 4mm; }
    .fiducial-bl { bottom: 4mm; left: 4mm; }
    .fiducial-br { bottom: 4mm; right: 4mm; }

    /* ป้ายเวรประจำวัน (เว้นระยะปลอดภัย ไม่ทับหมุดมุมขวาบน 8mm) */
    .sheet-corner-tag {
      position: absolute;
      top: 4.5mm;
      right: 18mm;
      text-align: right;
      border: 1.5px solid #1a5276;
      border-radius: 4px;
      padding: 2px 8px;
      background-color: #f8fafc;
      box-shadow: 0 1px 3px rgba(0,0,0,0.05);
      line-height: 1.1;
      z-index: 10;
    }
    .sheet-corner-tag .tag-english {
      font-size: 13pt;
      font-weight: 700;
      color: #1a5276;
      letter-spacing: 0.5px;
    }
    .sheet-corner-tag .tag-code {
      font-size: 8.5pt;
      font-weight: 700;
      color: #d35400;
    }

    /* โลโก้สารวัตรแบบฝังเดี่ยวใน CSS ครั้งเดียว ไม่ซ้ำซ้อน 5 ชุด */
    .sarawat-logo-mark {
      width: 13mm;
      height: 13mm;
      border-radius: 50%;
      border: 1px solid #1a5276;
      background-image: url('${logoBase64}');
      background-size: contain;
      background-repeat: no-repeat;
      background-position: center;
      display: inline-block;
      vertical-align: middle;
    }

    /* ตารางล็อกขนาดเป็น mm เพื่อให้ตำแหน่งตรงกันทุกเครื่อง */
    .attendance-table-wrapper {
      position: relative;
      margin-top: 2mm;
      display: flex;
      justify-content: center;
    }
    table.attendance-table {
      width: 268mm;
      max-width: 268mm;
      border-collapse: collapse;
      border: 1.5px solid #0f172a;
      table-layout: fixed;
      font-size: 8.5pt;
      background: #ffffff;
    }
    table.attendance-table th, table.attendance-table td {
      border: 1px solid #475569;
      padding: 0;
      text-align: center;
      vertical-align: middle;
      box-sizing: border-box;
    }
    table.attendance-table th {
      background-color: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
    }
    table.attendance-table th.col-room { width: 18mm; }
    table.attendance-table th.col-nick { width: 22mm; }
    table.attendance-table th.col-name { width: 48mm; text-align: left; padding-left: 3mm; }
    table.attendance-table th.col-id { width: 16mm; }
    table.attendance-table th.date-header {
      width: 12.5mm;
      font-size: 7.5pt;
      font-weight: 700;
      background-color: #e2e8f0;
    }
    table.attendance-table th.col-note { width: 14mm; }

    /* วงกลม OMR ขนาด 4.2mm ขอบเข้มชัดเจน */
    .omr-circle {
      width: 4.2mm;
      height: 4.2mm;
      border: 0.5mm solid #1e293b;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 6.5pt;
      font-weight: 600;
      color: #64748b;
      cursor: pointer;
      user-select: none;
      background: #ffffff;
      margin: 0 auto;
      box-sizing: border-box;
      transition: all 0.12s ease;
    }
    .omr-circle:hover {
      border-color: #0f172a;
      box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.3);
    }
    .omr-circle.marked-present {
      background-color: #0f172a !important;
      color: #ffffff !important;
      border-color: #0f172a !important;
    }

    .signatures-row {
      display: flex;
      justify-content: space-around;
      margin-top: 3mm;
      font-size: 8.5pt;
      color: #1e293b;
      text-align: center;
    }

    .nav-bar {
      width: 281mm;
      margin: 0 auto 10px auto;
      background: #1e293b;
      color: white;
      padding: 8px 16px;
      border-radius: 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      box-shadow: 0 2px 4px rgba(0,0,0,0.15);
    }
    .nav-links {
      display: flex;
      gap: 6px;
      align-items: center;
      flex-wrap: wrap;
    }
    .nav-btn {
      color: #cbd5e1;
      text-decoration: none;
      padding: 4px 10px;
      border-radius: 4px;
      background: #334155;
      font-size: 12px;
      transition: all 0.2s;
    }
    .nav-btn:hover {
      background: #3b82f6;
      color: white;
    }
    .btn-print {
      background-color: #27ae60;
      color: white;
      border: none;
      padding: 7px 14px;
      font-size: 13px;
      font-weight: bold;
      border-radius: 4px;
      cursor: pointer;
    }
    .btn-print:hover {
      background-color: #219653;
    }

    @media print {
      body {
        background: transparent !important;
        padding: 0 !important;
        margin: 0 !important;
      }
      .sheet-page {
        box-shadow: none !important;
        margin: 0 !important;
        border-radius: 0 !important;
        width: 100% !important;
        height: 196mm !important;
        min-height: 196mm !important;
        max-height: 196mm !important;
      }
      .no-print {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="nav-bar no-print">
    <div style="font-weight: bold; font-size: 14px;">
      สารวัตรเช็คชื่อ (รวมทุกรอบเวร - สมาชิกทั้งหมด ${allMembers.length} นาย)
    </div>
    <div class="nav-links">
      <span style="font-size: 11px; color: #94a3b8;">ข้ามไป:</span>
      <a href="#cover-page" class="nav-btn" style="background: #1e3a8a; color: #ffffff; font-weight: bold;">หน้าปก</a>
      <a href="#shift-M" class="nav-btn">จันทร์</a>
      <a href="#shift-T" class="nav-btn">อังคาร</a>
      <a href="#shift-W" class="nav-btn">พุธ</a>
      <a href="#shift-Th" class="nav-btn">พฤหัสบดี</a>
      <a href="#shift-F" class="nav-btn">ศุกร์</a>
      <button class="btn-print" onclick="window.print()">สั่งพิมพ์เอกสารทั้งหมด (Print All A4)</button>
    </div>
  </div>

  ${coverPageHtml}
  ${sectionsHtml}
</body>
</html>`;
}

  return {
    getSarawatLogoBase64,
    generateQRCodeSVG,
    getEnglishDayName,
    getAttendanceDates,
    generateAttendanceCoverPageHTML,
    getMemberSortKey,
    sortMembersByGradeRoomNumber,
    generateAttendanceSheetHTML,
    generateCombinedAttendanceSheetHTML
  };
}

module.exports = { createAttendanceSheets };
