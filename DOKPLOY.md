# نشر Print Hub على Dokploy

المشروع مجهز كخدمة **Docker Compose** تتكون من:

- `app`: تطبيق Node.js على المنفذ الداخلي `3001`.
- `database`: PostgreSQL 16 مع Volume دائم باسم `postgres-data`.
- `backup`: نسخة احتياطية أسبوعية لقاعدة البيانات، مع الاحتفاظ بآخر 4 نسخ.

قاعدة البيانات لا تُفتح للإنترنت، ولا توجد أسرار محفوظة في GitHub.

## 1. ربط GitHub

1. من Dokploy افتح **Git** ثم **GitHub**.
2. اختر **Create GitHub App** ثم ثبّت التطبيق على المستودع `Sayrawan190/Rocks_Printer`.
3. أنشئ Project جديدًا، ثم Service من نوع **Docker Compose**.
4. اختر GitHub كمصدر وحدد:
   - Repository: `Sayrawan190/Rocks_Printer`
   - Branch: `main`
   - Compose Path: `./docker-compose.yml`
5. فعّل **Auto Deploy** ليتجدد النشر مع كل Push إلى `main`.

## 2. متغيرات البيئة

من تبويب **Environment** الصق القيم التالية بعد استبدال كل قيمة تبدأ بـ `CHANGE_ME`:

```dotenv
POSTGRES_DB=print_hub
POSTGRES_USER=print_hub
POSTGRES_PASSWORD=CHANGE_ME_RANDOM_DATABASE_PASSWORD
SESSION_SECRET=CHANGE_ME_RANDOM_STRING_AT_LEAST_32_CHARACTERS
APP_PASSWORD_ABDULLAH=CHANGE_ME_STRONG_PASSWORD
APP_PASSWORD_BASEL=CHANGE_ME_STRONG_PASSWORD
APP_PASSWORD_SALEH=CHANGE_ME_STRONG_PASSWORD
```

يمكن توليد قيمة عشوائية قوية لكل سر بالأمر:

```bash
openssl rand -hex 32
```

كلمات مرور المستخدمين الأربع تُطبّق فقط عند إنشاء Volume قاعدة البيانات لأول مرة. تغييرها لاحقًا من Environment لا يغير كلمات المرور داخل التطبيق؛ استخدم صفحة إعدادات الحساب لذلك.

### إشعارات الجوال (اختياري)

إشعارات الآيفون تعمل تلقائيًا: عند أول تشغيل يولّد السيرفر مفاتيح VAPID ويحفظها في قاعدة البيانات. إذا أردت تثبيت المفاتيح بنفسك، ولّدها بالأمر `npx web-push generate-vapid-keys` وأضف:

```dotenv
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:you@your-domain.com
```

تغيير المفاتيح لاحقًا يلغي اشتراكات الأجهزة الحالية، ويلزم كل مستخدم إعادة تفعيل الإشعارات. الإشعارات تتطلب HTTPS، وعلى الآيفون تتطلب iOS 16.4 أو أحدث مع إضافة الموقع إلى الشاشة الرئيسية.

## 3. أول نشر

1. اضغط **Deploy**.
2. انتظر حتى تصبح خدمتا `database` و`app` بحالة Healthy.
3. إذا أردت معاينة سريعة قبل ربط الدومين، أنشئ نطاق `traefik.me` مؤقتًا من تبويب Domains واختر خدمة `app` والمنفذ `3000`.

> الدخول عبر جلسة Production يتطلب HTTPS. استخدم الدومين النهائي مع HTTPS لاختبار تسجيل الدخول.

## 4. ربط الدومين عبر Cloudflare Tunnel

الإعداد الحالي يستخدم Cloudflare Tunnel باسم `rocks` بدل فتح عنوان الخادم للعامة. سجل `printer.rocks.quest` موجود مسبقًا كـ CNAME خاص بالـ Tunnel.

1. في خدمة Compose افتح **Domains** ثم **Create Domain** وأدخل:
   - Host: `printer.rocks.quest`
   - Path: `/`
   - Internal Path: `/`
   - Service: `app`
   - Container Port: `3001`
   - HTTPS: `OFF`؛ Cloudflare ينهي اتصال HTTPS عند الحافة.
2. احفظ ثم أعد نشر Compose حتى يضيف Dokploy مسار Traefik.
3. اختبر المسار الداخلي قبل التحويل:

   ```bash
   curl -H "Host: printer.rocks.quest" http://SERVER_IP/healthz
   ```

4. بعد ظهور `{"status":"ok"}` افتح Cloudflare **Tunnels → rocks → Routes**، ثم غيّر Service URL لمسار `printer.rocks.quest` من الخدمة القديمة إلى:

   ```text
   http://localhost:80
   ```

5. تأكد أن `https://printer.rocks.quest/healthz` يعمل. اترك إعداد DNS كما هو ولا تستبدل سجل Tunnel بسجل `A`.

## 5. البيانات والنسخ الاحتياطية

- البيانات محفوظة في Docker Volume، لذلك تبقى عند إعادة النشر.
- حذف خدمة Compose مع الـ Volumes أو حذف `postgres-data` يمسح البيانات نهائيًا.
- قاعدة البيانات الجديدة تبدأ بالبيانات الموجودة في `database/seed.sql`. يمكن استيراد نسخة JSON أحدث من داخل لوحة الإدارة بعد أول دخول.

### النسخ الأسبوعية

- خدمة `backup` تأخذ أول نسخة عند أول نشر، ثم نسخة كل 7 أيام. إعادة النشر لا تنشئ نسخًا إضافية.
- النسخ محفوظة على السيرفر في `/var/backups/print-hub`، خارج Docker Volumes، فلا تُحذف بحذفها. لتغيير المسار أضف `BACKUP_HOST_DIR` في Environment.
- عند نجاح النسخة الخامسة تُحذف الأقدم. إذا فشلت نسخة تبقى النسخ السابقة كما هي وتُعاد المحاولة كل ساعة.
- تظهر الخدمة Unhealthy إذا مرّت 8 أيام دون نسخة جديدة.
- النسخ تشمل قاعدة البيانات فقط، ولا تشمل الملفات والصور المرفوعة في `uploads-data`.
- النسخ على السيرفر نفسه، فلا تحمي من تلف القرص. انسخها إلى جهاز آخر من وقت لآخر.

### استرجاع نسخة

> الاسترجاع يستبدل البيانات الحالية بالكامل ببيانات النسخة.

1. أوقف حاوية `app` فقط، واترك `database` و`backup` تعملان.
2. افتح Terminal لحاوية `backup` واعرض النسخ:

   ```bash
   ls -lh /backups
   ```

3. استرجع النسخة المطلوبة بعد تغيير اسم الملف:

   ```bash
   pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error --dbname="${DATABASE_URL:-$PGDATABASE}" /backups/print_hub-YYYY-MM-DD_HHMMSS.dump
   ```

4. شغّل حاوية `app` من جديد. إذا فشل الاسترجاع تبقى البيانات الحالية دون تغيير.

## فحص سريع بعد النشر

- `https://YOUR_DOMAIN/healthz` يعيد `{"status":"ok"}`.
- تسجيل الدخول يعمل بإحدى كلمات المرور التي وضعتها في Environment.
- سجلات `app` لا تحتوي أخطاء اتصال PostgreSQL.
- خدمات `app` و`database` و`backup` تظهر Healthy.
- سجلات `backup` تحتوي `Backup saved`.
