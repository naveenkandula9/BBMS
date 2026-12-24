const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const slides = [
  { title: 'BBMS, explained simply', lines: ['A short visual guide to your donor account.', 'We will cover appointments, camps, and where your data is stored.'], tag: 'EDUCATIONAL DEMONSTRATION', boxes: ['Your browser', 'BBMS app', 'MySQL database'] },
  { title: '1. Open your donor portal', lines: ['After signing in, open Your dashboard.', 'Click Open donor portal to see your donor information.'], tag: 'START HERE', boxes: ['Sign in', 'Your dashboard', 'Open donor portal'] },
  { title: '2. Your donation overview', lines: ['Total donations: collections recorded in this app.', 'Next appointment: your next future booking.', 'Recorded eligibility: an assessment entered by staff.'], tag: 'DONOR PORTAL', boxes: ['Total donations  0', 'Next appointment  None', 'Eligibility  Not assessed'] },
  { title: '3. Your donor profile', lines: ['Enter your address and city, then click Save profile.', 'Choose whether you are available for enquiries and consent to donor notifications.'], tag: 'YOUR CHOICE', boxes: ['Address + city', 'Availability', 'Notification consent'] },
  { title: '4. Book a test appointment', lines: ['Choose a demonstration blood bank.', 'Select an available time and click Book slot.', 'Your booking should appear in Your appointments.'], tag: 'INDIVIDUAL TIME SLOT', boxes: ['1  Choose bank', '2  Select time', '3  Book slot'] },
  { title: '5. What is a camp?', lines: ['A camp is a group blood-donation event at a venue.', 'Open Camps to see the listed events and register when available.', 'A bank appointment is an individual time slot.'], tag: 'APPOINTMENT VS CAMP', boxes: ['Appointment', 'Individual time', 'Camp  =  group event'] },
  { title: '6. These bookings are only tests', lines: ['The banks and camps shown in your local app are demonstration records.', 'A test booking does not mean you need to visit a real place.', 'Donation eligibility is assessed by qualified staff.'], tag: 'IMPORTANT', boxes: ['Demo data', 'Test booking', 'No real visit required'] },
  { title: '7. Where is your data saved?', lines: ['Your browser sends your actions to the BBMS backend API.', 'The backend reads and writes data in the local MySQL database.', 'Accounts, profiles, bookings, camps, and inventory are database records.'], tag: 'DATA FLOW', boxes: ['Browser', 'Backend API', 'MySQL'] },
  { title: '8. Your database stays on this computer', lines: ['MySQL uses the Docker volume named bbms_mysql-data.', 'Docker Desktop storage was moved to the D: drive.', 'Stopping the app normally keeps the volume and its data.'], tag: 'LOCAL STORAGE', boxes: ['MySQL', 'bbms_mysql-data', 'Docker storage on D:'] },
  { title: '9. Verification emails use Mailpit', lines: ['Open localhost:8025 to find test verification emails.', 'The local test setup captures them in Mailpit.', 'It does not send these test emails to your Gmail inbox.'], tag: 'TEST EMAILS', boxes: ['Sign up', 'Mailpit :8025', 'Verify email'] },
  { title: 'You are ready to explore', lines: ['Try a test appointment, then check Your appointments.', 'Explore Camps and your donor profile at your own pace.', 'Some features and translations are still incomplete.'], tag: 'THANK YOU', boxes: ['Explore', 'Test', 'Ask questions'] }
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.setContent('<html><body style="margin:0;background:#111"><canvas id="screen" width="1280" height="720"></canvas></body></html>');
  const data = await page.evaluate(async (slides) => {
    const canvas = document.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    const round = (x, y, w, h, radius, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x,y,w,h,radius); ctx.fill(); };
    const wrap = (text, x, y, maxWidth, lineHeight) => {
      let line = ''; let count = 0;
      for (const word of text.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > maxWidth && line) { ctx.fillText(line,x,y+count++*lineHeight); line=word; } else line=next;
      }
      if (line) ctx.fillText(line,x,y+count++*lineHeight);
      return count * lineHeight;
    };
    function render(index) {
      const s=slides[index];
      const bg=ctx.createLinearGradient(0,0,1280,720); bg.addColorStop(0,'#10141f'); bg.addColorStop(1,'#231923'); ctx.fillStyle=bg;ctx.fillRect(0,0,1280,720);
      round(70,52,45,45,13,'#b63859'); ctx.fillStyle='#fff';ctx.font='bold 23px Arial';ctx.fillText('+',85,82);
      ctx.fillStyle='#f8fafc';ctx.font='bold 22px Arial';ctx.fillText('BBMS  /  SIMPLE GUIDE',130,82);
      ctx.fillStyle='#f0a9bd';ctx.font='bold 17px Arial';ctx.fillText(s.tag,72,155);
      ctx.fillStyle='#ffffff';ctx.font='bold 46px Arial';wrap(s.title,70,220,1110,55);
      let y=293; ctx.font='28px Arial';ctx.fillStyle='#e2e8f0';
      for (const line of s.lines) { ctx.fillStyle='#f58bab';ctx.fillText('•',76,y);ctx.fillStyle='#e2e8f0';y+=wrap(line,104,y,1050,39)+16; }
      const by=535; const bw=335; const gap=52;
      s.boxes.forEach((b,i)=>{let x=70+i*(bw+gap);round(x,by,bw,76,15,'#332b38');ctx.fillStyle='#ffffff';ctx.font='bold 21px Arial';wrap(b,x+20,by+46,bw-38,27);if(i<2){ctx.fillStyle='#ed8ba7';ctx.font='bold 27px Arial';ctx.fillText('›',x+bw+15,by+48);}});
      ctx.fillStyle='#a8b3c4';ctx.font='16px Arial';ctx.fillText('Illustrated guide  •  Synthetic example  •  No real donation booking',72,665);
      ctx.fillText(`${index+1} / ${slides.length}`,1147,665);
      round(70,687,1140,5,3,'#3a3440'); round(70,687,1140*(index+1)/slides.length,5,3,'#d04c6d');
    }
    const stream=canvas.captureStream(12);
    const codec = ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(MediaRecorder.isTypeSupported);
    const recorder=new MediaRecorder(stream,{mimeType:codec,videoBitsPerSecond:1800000});
    const chunks=[]; recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    const finished=new Promise(resolve=>recorder.onstop=resolve);
    render(0); recorder.start();
    for(let i=0;i<slides.length;i++){render(i);await new Promise(r=>setTimeout(r,7000));}
    render(slides.length-1);
    await new Promise(r=>setTimeout(r,300));
    recorder.stop();await finished;
    return await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(new Blob(chunks,{type:'video/webm'}));});
  }, slides);
  const target=path.resolve('BBMS-simple-video-guide.webm');
  fs.writeFileSync(target,Buffer.from(data.split(',')[1],'base64'));
  console.log(`Saved ${target} (${fs.statSync(target).size} bytes)`);
  await browser.close();
})().catch(error=>{console.error(error);process.exitCode=1});
