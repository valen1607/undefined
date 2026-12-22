# GangCheck — Supabase + Discord
เว็บ HTML/CSS/JS สำหรับ GitHub Pages รองรับสมาชิก Discord และหัวหน้า/ผู้ดูแล Username + Password, เปิดรอบเช็กชื่อ, ตรวจรูป, ปรับโลโก้, สรุป CSV และเก็บข้อมูลส่วนตัวผ่าน RLS

## 1. สร้างตาราง
เปิดโปรเจกต์ Supabase > SQL Editor (ไอคอน >_ ด้านซ้าย) > New query
เปิดไฟล์ supabase-schema.sql คัดลอกทั้งหมดแล้ว Run เพียงครั้งเดียว
สคริปต์สร้างตาราง, bucket gang-proofs แบบ private, RLS และ RPC
อย่าปิด RLS หรือเปลี่ยน Storage เป็น public

## 2. Discord
1. https://discord.com/developers/applications > New Application > ตั้งชื่อ GangCheck
2. Supabase > Authentication > Sign In / Providers > Discord
3. นำ Callback URL ที่ Supabase แสดง ไปวางใน Discord OAuth2 > Redirects > Save Changes
4. คัดลอก Client ID และ Client Secret จาก Discord OAuth2 ใส่ใน Supabase แล้วเปิด Enable และ Save
5. อย่าแชร์ Client Secret

## 3. สร้างบัญชีหัวหน้า (ไม่ต้องใช้เมลจริง)
Supabase > Authentication > Users > Add user > Create user
Email: admin@gangcheck.example.com (ชื่อสมมติ ใช้เฉพาะเบื้องหลัง)
Password: ตั้งรหัสผ่านยาวและไม่ซ้ำกับที่อื่น
เลือก Auto Confirm User ถ้ามี และสร้าง
คัดลอก UID (UUID) ของบัญชีจาก Users ไปแทนที่ข้อความ ACTUAL_UID ในคำสั่ง SQL นี้ แล้ว Run:
```sql
insert into public.members(uid,name,code,role)
values ('ACTUAL_UID','หัวหน้าแก๊ง','GANG-ADMIN','admin');
```
บนเว็บกรอก Username: admin และรหัสผ่านที่ตั้ง ไม่ต้องกรอกอีเมล
ห้ามนำรหัสผ่านไปใส่ในไฟล์เว็บ
ผู้ดูแลคนอื่น: สร้างบัญชีเช่น mod1@gangcheck.example.com แบบ Auto Confirm User และนำ UID มาเพิ่มในเมนูจัดการสมาชิก โดยเลือก moderator
Admin เท่านั้นจัดการรายชื่อ สิทธิ์ และโลโก้; moderator ตรวจหลักฐาน/เปิดรอบได้
สมาชิก Discord ล็อกอินครั้งแรก ได้หน้าแจ้ง UID; ให้แจ้ง UID และชื่อในเกมกับหัวหน้าเพื่อเพิ่มเป็น member
หากไม่ได้รับอนุมัติ จะอ่านข้อมูลแก๊ง/รูปหลักฐานไม่ได้

## 4. เชื่อมเว็บ
Supabase > Settings > API Keys หรือปุ่ม Connect > API Keys
คัดลอก Project URL และ Publishable key (sb_publishable_... หรือ legacy anon key)
เปิด dist/supabase-config.js (หรือ supabase-config.js ใน ZIP)
แทน publishableKey ที่ยังว่างด้วยคีย์นี้
ห้ามใส่ secret key, service_role, Database password, Discord Client Secret

## 5. GitHub Pages
สร้าง repository บน GitHub เช่น gangcheck
อัปโหลดไฟล์ทั้งหมดภายใน dist/ (หรือไฟล์ที่แตก ZIP ไว้) ไปยัง root ของ repo
Settings > Pages > Deploy from a branch > main > /(root) > Save
เมื่อได้ URL เช่น https://YOUR-NAME.github.io/gangcheck/:
Supabase > Authentication > URL Configuration: ตั้ง Site URL เป็น URL เว็บไซต์จริง
เพิ่ม URL เดียวกันใน Redirect URLs (รวม / ท้าย URL)
ตั้ง redirectUrl ใน supabase-config.js เป็น URL เดียวกันและ commit
รอ GitHub Pages deploy แล้วทดสอบทั้ง 3 บทบาท
GitHub repository ไม่จำเป็นต้องเชื่อมกับ Supabase dashboard

## 6. หลักฐาน
สมาชิกส่ง JPG, PNG, WEBP สูงสุด 20 MB (ย่อภาพก่อนเก็บใน private Storage)
ระบบบันทึกเวลาส่งจากเซิร์ฟเวอร์, เวลาถ่าย EXIF (หากมี), เวลาแก้ไขไฟล์ และแจ้งเตือน hash ซ้ำที่ฝั่งผู้ดูแล
EXIF และ hash ที่รายงานโดย client สามารถปลอมได้ และภาพเก่าที่แก้ไขอาจไม่ตรง hash; ไม่ใช่ระบบพิสูจน์เวลาแท้จริง
ควรกำหนดให้ภาพเห็นเวลาในเกมและตรวจด้วยตนเอง
ผู้ดูแลสามารถอนุมัติ สาย หรือส่งกลับให้ส่งใหม่ได้
รูปที่ถูกแทนที่อาจยังอยู่ใน Storage ต้องจัดการพื้นที่และระยะเวลาเก็บข้อมูลตามความเหมาะสม

## โหมดทดลอง
หากไม่ใส่ publishableKey จะเปิด demo ใช้ข้อมูลในเครื่อง ไม่เชื่อม Supabase
เมื่อใส่คีย์ จะใช้หน้าล็อกอินจริง
โปรดทดสอบระบบจริงหลังตั้งค่าโปรเจกต์ก่อนให้สมาชิกใช้
