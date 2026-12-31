export type Locale = 'en' | 'ur';

export const TRANSLATIONS = {
  // Navigation
  'nav.superAdmin': { en: 'Super Admin Panel', ur: 'سپر ایڈمن پینل' },
  'nav.dashboard': { en: 'Dashboard', ur: 'ڈیش بورڈ' },
  'nav.classes': { en: 'Classes', ur: 'کلاسز' },
  'nav.students': { en: 'Students', ur: 'طلبہ' },
  'nav.attendance': { en: 'Attendance', ur: 'حاضری' },
  'nav.subjects': { en: 'Subjects & Exams', ur: 'مضامین و امتحانات' },
  'nav.fees': { en: 'Fee Management', ur: 'فیس کا انتظام' },
  'nav.expenses': { en: 'Expenses', ur: 'اخراجات' },
  'nav.results': { en: 'Results', ur: 'نتائج' },
  'nav.meritList': { en: 'Merit List', ur: 'میرٹ لسٹ' },
  'nav.reports': { en: 'Reports', ur: 'رپورٹس' },
  'nav.settings': { en: 'Settings', ur: 'ترتیبات' },

  // Header & Roles
  'app.subtitle': { en: 'Maktab Result Portal', ur: 'مکتب رزلٹ پورٹل' },
  'app.umbrella': { en: 'Ihya-ul-Makatib Khrew', ur: 'احیاء المکاتب کھریو' },
  'app.session': { en: 'Session', ur: 'تعلیمی سال' },
  'app.signOut': { en: 'Sign Out', ur: 'سائن آؤٹ' },
  'app.openMenu': { en: 'Open menu', ur: 'مینو کھولیں' },
  'app.closeSidebar': { en: 'Close sidebar', ur: 'سائیڈبار بند کریں' },
  'app.allMaktabs': { en: 'All Maktabs', ur: 'تمام مکاتب' },
  'app.allKhrewMaktabs': { en: 'All Khrew Maktabs', ur: 'تمام کھریو مکاتب' },
  'app.allMaktabsCombined': { en: 'All Maktabs', ur: 'تمام مکاتب' },
  'app.assignedMaktab': { en: 'Assigned Maktab', ur: 'مختص مکتب' },
  'app.noSession': { en: 'No Session', ur: 'کوئی سیشن نہیں' },
  'app.noActiveSession': { en: 'No Active Session', ur: 'کوئی فعال سیشن نہیں' },
  'app.createSession': { en: 'Create Session', ur: 'نیا سیشن بنائیں' },

  // Super Admin Panel
  'super.oversightBadge': { en: 'Umbrella Oversight', ur: 'مجموعی نگرانی' },
  'super.subtitle': {
    en: 'Combined oversight across Khrew Maktabs. Click Open to enter an isolated workspace.',
    ur: 'کھریو کے تمام مکاتب کی مجموعی نگرانی۔ علیحدہ مکتب کھولنے کے لیے اوپن پر کلک کریں۔',
  },
  'super.createAccount': { en: 'Create Maktab Account', ur: 'مکتب اکاؤنٹ بنائیں' },
  'super.addMaktab': { en: 'Add New Maktab', ur: 'نیا مکتب شامل کریں' },
  'super.totalMaktabs': { en: 'Total Maktabs', ur: 'کل مکاتب' },
  'super.pendingApprovals': { en: 'Pending Approvals', ur: 'زیرِ التوا منظوری' },
  'super.totalStudents': { en: 'Total Students', ur: 'کل طلبہ' },
  'super.feesCollected': { en: 'Fees Collected', ur: 'وصول شدہ فیس' },
  'super.tabMaktabs': { en: 'Maktabs', ur: 'مکاتب' },
  'super.tabAccounts': { en: 'Accounts', ur: 'اکاؤنٹس' },
  'super.tabStudents': { en: 'Students', ur: 'طلبہ' },
  'super.tabApprovals': { en: 'Approvals', ur: 'منظوریاں' },
  'super.tabAudit': { en: 'Audit Log', ur: 'آڈٹ لاگ' },
  'super.colArea': { en: 'Area', ur: 'علاقہ' },
  'super.colClasses': { en: 'Classes', ur: 'کلاسز' },
  'super.colActions': { en: 'Actions', ur: 'اقدامات' },
  'super.approve': { en: 'Approve', ur: 'منظور کریں' },
  'super.suspend': { en: 'Suspend', ur: 'معطل کریں' },
  'super.open': { en: 'Open', ur: 'کھولیں' },
  'role.superAdmin': { en: 'Super Admin', ur: 'سپر ایڈمن' },
  'role.maktabAdmin': { en: 'Maktab Admin', ur: 'مکتب ایڈمن' },
  'role.demoAdmin': { en: 'Demo Admin', ur: 'ڈیمو ایڈمن' },
  'common.searchPlaceholder': { en: 'Search students...', ur: 'طلبہ تلاش کریں...' },
  'common.back': { en: 'Back', ur: 'واپس' },
  'common.cancel': { en: 'Cancel', ur: 'منسوخ' },
  'common.save': { en: 'Save', ur: 'محفوظ کریں' },
  'common.edit': { en: 'Edit', ur: 'ترمیم' },
  'common.delete': { en: 'Delete', ur: 'حذف کریں' },
  'common.change': { en: 'Change', ur: 'تبدیل کریں' },
  'common.add': { en: '+ Add', ur: '+ شامل کریں' },
  'common.print': { en: 'Print', ur: 'پرنٹ' },
  'common.downloadPdf': { en: 'Download PDF', ur: 'پی ڈی ایف ڈاؤنلوڈ' },
  'common.downloadingPdf': { en: 'Generating PDF...', ur: 'پی ڈی ایف تیار ہو رہی ہے...' },
  'common.none': { en: 'None recorded', ur: 'کوئی اندراج نہیں' },
  'common.notAdded': { en: 'Not added', ur: 'درج نہیں' },

  // Statuses & Fee Dots
  'status.active': { en: 'Active', ur: 'فعال' },
  'status.suspended': { en: 'Suspended', ur: 'معطل' },
  'status.archived': { en: 'Archived', ur: 'آرکائیو' },
  'status.activeOnly': { en: 'Active Only', ur: 'صرف فعال' },
  'status.allStudents': { en: 'All Students', ur: 'تمام طلبہ' },
  'status.all': { en: 'All', ur: 'سب' },
  'fee.paid': { en: 'Paid', ur: 'ادا شدہ' },
  'fee.due': { en: 'Due', ur: 'واجب الادا' },
  'fee.waived': { en: 'Waived', ur: 'معاف' },
  'fee.partial': { en: 'Due', ur: 'واجب الادا' },
  'fee.unknown': { en: '—', ur: '—' },
  'fee.manual': { en: 'Manual', ur: 'دستی' },
  'fee.auto': { en: 'Auto', ur: 'خودکار' },
  'fee.monthlyBase': { en: 'Monthly Base', ur: 'ماہانہ بنیاد' },
  'fee.autoCollect': { en: 'Auto-Collect', ur: 'آٹو کلیکٹ' },
  'fee.savePlan': { en: 'Save Fee Plan', ur: 'فیس پلان محفوظ کریں' },
  'fee.previewAfterSave': { en: 'After Save', ur: 'محفوظ کرنے کے بعد' },

  // Academic Sessions (Multi-Maktab CRUD)
  'sessions.title': { en: 'Academic Sessions', ur: 'تعلیمی سیشنز' },
  'sessions.subtitle': {
    en: 'Create, activate, edit, archive, or delete isolated sessions per Maktab.',
    ur: 'ہر مکتب کے لیے علیحدہ سیشن بنائیں، فعال کریں، ترمیم کریں، آرکائیو یا حذف کریں۔',
  },
  'sessions.manageSessions': { en: 'Manage Sessions', ur: 'سیشنز کا انتظام' },
  'sessions.addSession': { en: 'Add Session', ur: 'نیا سیشن' },
  'sessions.editSession': { en: 'Edit Academic Session', ur: 'سیشن میں ترمیم' },
  'sessions.deleteSession': { en: 'Delete Session', ur: 'سیشن حذف کریں' },
  'sessions.archiveSession': { en: 'Archive', ur: 'آرکائیو' },
  'sessions.archiveInstead': { en: 'Archive Instead', ur: 'بجائے آرکائیو کریں' },
  'sessions.restoreSession': { en: 'Restore', ur: 'بحال کریں' },
  'sessions.setActive': { en: 'Set Active', ur: 'فعال کریں' },
  'sessions.changeSession': { en: 'Change Session', ur: 'سیشن تبدیل کریں' },
  'sessions.assignSession': { en: 'Assign Session', ur: 'سیشن تفویض کریں' },
  'sessions.allSessions': { en: 'All Sessions', ur: 'تمام سیشنز' },
  'sessions.noSessionFilter': { en: 'No Session Only', ur: 'بغیر سیشن طلبہ' },
  'sessions.leaveNoSession': { en: 'Leave as "No Session"', ur: '"کوئی سیشن نہیں" کے طور پر چھوڑیں' },
  'sessions.moveStudentsTo': { en: 'Move students to another session (optional)', ur: 'طلبہ کو دوسرے سیشن میں منتقل کریں (اختیاری)' },
  'sessions.assignAllToSession': { en: 'Assign All to Session', ur: 'سب کو سیشن میں تفویض کریں' },
  'sessions.noSessionBanner': {
    en: 'student(s) currently have No Session. Assign them to a session anytime without losing records.',
    ur: 'طالب علم فی الحال کسی سیشن سے منسلک نہیں ہیں۔ ریکارڈ ضائع کیے بغیر کسی بھی وقت سیشن تفویض کریں۔',
  },
  'sessions.detachNotice': {
    en: 'Enrolled students will NOT be deleted — they will move to "No Session" and remain visible in Student Directory so you can assign them anytime.',
    ur: 'داخل طلبہ حذف نہیں ہوں گے — وہ "کوئی سیشن نہیں" میں منتقل ہو جائیں گے اور طلبہ کی فہرست میں نظر آتے رہیں گے۔',
  },
  'sessions.name': { en: 'Session Name', ur: 'سیشن کا نام' },
  'sessions.startDate': { en: 'Start Date', ur: 'آغاز کی تاریخ' },
  'sessions.endDate': { en: 'End Date', ur: 'اختتام کی تاریخ' },
  'sessions.defaultFee': { en: 'Default Monthly Fee (INR)', ur: 'بنیادی ماہانہ فیس (روپے)' },
  'sessions.examMaxMarks': { en: 'Exam Max Marks', ur: 'امتحان کے کل نمبر' },
  'sessions.attMaxMarks': { en: 'Attendance Max Marks', ur: 'حاضری کے کل نمبر' },
  'sessions.passingPct': { en: 'Passing %', ur: 'کامیابی کا فیصد' },
  'sessions.setAsActive': { en: 'Set as Active Session for this Maktab', ur: 'اس مکتب کا فعال سیشن مقرر کریں' },
  'sessions.colDates': { en: 'Dates', ur: 'مدت' },
  'sessions.colMaxMarks': { en: 'Marks / Pass', ur: 'نمبرات / کامیابی' },
  'sessions.emptyTitle': { en: 'No academic sessions found', ur: 'کوئی تعلیمی سیشن موجود نہیں' },
  'sessions.emptyDesc': {
    en: 'Click + Add Session to create an academic session for a Maktab.',
    ur: 'کسی مکتب کا تعلیمی سیشن شامل کرنے کے لیے نیا سیشن بٹن دبائیں۔',
  },

  // Student Directory
  'dir.title': { en: 'Student Directory', ur: 'طلبہ کی فہرست' },
  'dir.addStudent': { en: 'Add Student', ur: 'طالب علم شامل کریں' },
  'dir.selectClassPlaceholder': { en: '-- Select Class --', ur: '-- کلاس منتخب کریں --' },
  'dir.invalidClassError': {
    en: 'Please select a valid active class before enrolling.',
    ur: 'داخلہ سے قبل درست فعال کلاس منتخب کریں۔',
  },
  'dir.enrollingIntoHint': {
    en: 'Enrolling into: {className} · Next free roll: #{roll}',
    ur: 'داخلہ کلاس: {className} · اگلا خالی رول نمبر: #{roll}',
  },
  'dir.shown': { en: 'Shown', ur: 'ظاہر' },
  'dir.allClasses': { en: 'All Classes', ur: 'تمام کلاسز' },
  'dir.listView': { en: 'List view', ur: 'فہرست' },
  'dir.gridView': { en: 'Grid view', ur: 'گرڈ' },
  'dir.colStudent': { en: 'Student', ur: 'طالب علم' },
  'dir.colRollId': { en: 'Roll / ID', ur: 'رول / آئی ڈی' },
  'dir.colMaktab': { en: 'Maktab', ur: 'مکتب' },
  'dir.colClass': { en: 'Class', ur: 'کلاس' },
  'dir.colStatus': { en: 'Status', ur: 'حیثیت' },
  'dir.colFee': { en: 'Fee', ur: 'فیس' },
  'dir.transferClass': { en: 'Transfer Class', ur: 'کلاس تبدیل کریں' },
  'dir.deleteStudent': { en: 'Delete Student', ur: 'طالب علم حذف کریں' },
  'dir.sonOf': { en: 'S/O', ur: 'ولد' },
  'dir.rollPrefix': { en: 'Roll #', ur: 'رول نمبر ' },
  'dir.emptyTitle': { en: 'No students found', ur: 'کوئی طالب علم نہیں ملا' },
  'dir.emptySearchDesc': {
    en: 'Try clearing your search or switching status/class filters.',
    ur: 'اپنی تلاش صاف کریں یا کلاس اور حیثیت کا فلٹر تبدیل کریں۔',
  },
  'dir.emptyDefaultDesc': {
    en: 'Enroll your first student to begin managing attendance, exams, fees, and rankings.',
    ur: 'حاضری، امتحانات اور فیس کے انتظام کے لیے پہلا طالب علم درج کریں۔',
  },
  'dir.enrollStudent': { en: 'Enroll Student', ur: 'نیا داخلہ' },

  // Student Profile & Action Modals
  'profile.editDetails': { en: 'Edit Details', ur: 'تفصیلات میں ترمیم' },
  'profile.suspendArchive': { en: 'Suspend / Archive', ur: 'معطل / آرکائیو' },
  'profile.resultCard': { en: 'Result Card', ur: 'رزلٹ کارڈ' },
  'profile.printProfile': { en: 'Print', ur: 'پرنٹ' },
  'profile.latestResult': { en: 'Latest Result', ur: 'تازہ ترین نتیجہ' },
  'profile.attendance': { en: 'Attendance', ur: 'حاضری' },
  'profile.feeStatus': { en: 'Fee Status', ur: 'فیس کی کیفیت' },
  'profile.examsRecorded': { en: 'Exams Recorded', ur: 'درج امتحانات' },
  'profile.tabOverview': { en: 'Overview', ur: 'مجموعی جائزہ' },
  'profile.tabExams': { en: 'Exams & Marks', ur: 'امتحانات و نمبرات' },
  'profile.tabAttendance': { en: 'Attendance', ur: 'حاضری' },
  'profile.tabFees': { en: 'Fees & Auto-Collect', ur: 'فیس و آٹو کلیکٹ' },
  'profile.tabClassHistory': { en: 'Class History', ur: 'کلاس ہسٹری' },

  // Class Transfer & History + Delete Modal
  'transfer.title': { en: 'Transfer Class', ur: 'کلاس منتقلی' },
  'transfer.currentClass': { en: 'Current Class', ur: 'موجودہ کلاس' },
  'transfer.currentSession': { en: 'Current Session', ur: 'موجودہ تعلیمی سال' },
  'transfer.targetClass': { en: 'Target Class', ur: 'مطلوبہ کلاس' },
  'transfer.targetSession': { en: 'Target Session', ur: 'نیا تعلیمی سال' },
  'transfer.newRoll': { en: 'New Roll Number', ur: 'نیا رول نمبر' },
  'transfer.date': { en: 'Transfer Date', ur: 'تاریخِ منتقلی' },
  'transfer.reason': { en: 'Transfer Reason', ur: 'منتقلی کی وجہ' },
  'transfer.reasonPlaceholder': {
    en: 'e.g. Annual Promotion, Mid-term transfer...',
    ur: 'مثلاً سالانہ ترقی، درمیانی منتقلی...',
  },
  'transfer.preserveNote': {
    en: 'Previous class & marks remain preserved in Class History and will never be overwritten.',
    ur: 'سابقہ کلاس اور امتحانی نمبرات کلاس ہسٹری میں محفوظ رہیں گے اور کبھی ضائع نہیں ہوں گے۔',
  },
  'transfer.transferType': { en: 'Transfer Type', ur: 'منتقلی کی قسم' },
  'transfer.promotion': { en: 'Promotion', ur: 'ترقی' },
  'transfer.demotion': { en: 'Demotion', ur: 'تنزلی' },
  'transfer.transferredBadge': { en: 'Transferred', ur: 'منتقل شدہ' },
  'transfer.available': { en: 'Available', ur: 'دستیاب' },
  'transfer.promotionNote': {
    en: "No 'Transferred' tag will be shown.",
    ur: "کوئی 'منتقل شدہ' ٹیگ نہیں دکھایا جائے گا۔",
  },
  'transfer.demotionNote': {
    en: "Student will be tagged 'Transferred' in Directory & Profile.",
    ur: "طالب علم ڈائریکٹری اور پروفائل میں 'منتقل شدہ' ٹیگ کے ساتھ ظاہر ہوگا۔",
  },
  'transfer.confirmPromotion': { en: 'Confirm Promotion', ur: 'ترقی کی تصدیق کریں' },
  'transfer.confirmDemotion': { en: 'Confirm Demotion', ur: 'تنزلی کی تصدیق کریں' },
  'transfer.demotedFromLabel': {
    en: 'Transferred (Demoted from {className})',
    ur: 'منتقل شدہ ({className} سے تنزلی)',
  },
  'transfer.promotedFromLabel': {
    en: 'Promoted from {className}',
    ur: '{className} سے ترقی',
  },
  'transfer.autoAssignedNote': {
    en: 'Roll #{oldRoll} is held by {name} (Active) — Auto-assigned Roll #{newRoll}',
    ur: 'رول نمبر #{oldRoll} فعال طالب علم {name} کے پاس ہے — خودکار طور پر رول نمبر #{newRoll} دیا گیا',
  },
  'transfer.rollTakenError': {
    en: 'Roll #{roll} is already held by active student {name} in this class.',
    ur: 'رول نمبر #{roll} اس کلاس میں فعال طالب علم {name} کے پاس پہلے سے موجود ہے۔',
  },
  'transfer.useNextFree': { en: 'Use next free (#{roll})', ur: 'اگلا خالی نمبر استعمال کریں (#{roll})' },
  'restore.conflictNotice': {
    en: 'Roll #{roll} is active for {name}. Restoring assigns Roll #{nextFree} while keeping permanent ID {code} and past marks intact.',
    ur: 'رول نمبر #{roll} فعال طالب علم {name} کے پاس ہے۔ بحالی پر نیا رول نمبر #{nextFree} ملے گا جبکہ مستقل آئی ڈی {code} اور سابقہ نمبرات محفوظ رہیں گے۔',
  },
  'restore.restoreAsRollBtn': {
    en: 'Restore as Roll #{roll}',
    ur: 'رول نمبر #{roll} کے طور پر بحال کریں',
  },
  'class.deleteNotEnabledError': {
    en: 'Delete permission is not enabled in the database yet. Apply the class-delete migration in Supabase SQL Editor or use Archive Class.',
    ur: 'ڈیٹا بیس میں کلاس حذف کرنے کی اجازت ابھی فعال نہیں ہے۔ سپابیس SQL ایڈیٹر میں مائیگریشن چلائیں یا کلاس آرکائیو کریں۔',
  },
  'delete.title': { en: 'Delete / Archive Student', ur: 'طالب علم حذف یا آرکائیو کریں' },
  'delete.linkedWarningTitle': {
    en: 'Historical records exist for this student',
    ur: 'اس طالب علم کا سابقہ تعلیمی و مالی ریکارڈ موجود ہے',
  },
  'delete.recommendArchive': {
    en: 'Recommended: Archive Student to keep all past fee receipts, attendance, and exam marks intact.',
    ur: 'سفارش: تمام سابقہ فیس، حاضری اور امتحانی نمبرات محفوظ رکھنے کے لیے آرکائیو کریں۔',
  },
  'delete.archiveBtn': { en: 'Archive Student', ur: 'طالب علم آرکائیو کریں' },
  'delete.permanentSection': {
    en: 'Permanent Deletion (Test / Mistaken Entry)',
    ur: 'مستقل حذف (صرف غلط یا آزمائشی اندراج کے لیے)',
  },
  'delete.typeDeletePrompt': {
    en: 'Type DELETE to permanently remove this student and all linked records:',
    ur: 'اس طالب علم اور تمام متعلقہ ریکارڈ کو مستقل حذف کرنے کے لیے DELETE لکھیں:',
  },
  'delete.confirmPermanentBtn': { en: 'Delete Permanently', ur: 'مستقل حذف کریں' },
  'delete.zeroLinkedSafe': {
    en: 'Zero linked exam, attendance, fee, or transfer records found. Safe to delete permanently.',
    ur: 'کوئی متعلقہ امتحان، حاضری، فیس یا منتقلی ریکارڈ موجود نہیں۔ مستقل حذف کرنا محفوظ ہے۔',
  },
  'delete.fkBlockedError': {
    en: 'Cannot permanently delete this student because linked exam, attendance, fee, or class-history records still reference them. Archive the student instead to preserve records.',
    ur: 'اس طالب علم کو مستقل حذف نہیں کیا جا سکتا کیونکہ امتحانات، حاضری، فیس یا کلاس ہسٹری کا ریکارڈ منسلک ہے۔ ریکارڈ محفوظ رکھنے کے لیے آرکائیو کریں۔',
  },
  'history.previousClasses': { en: 'Previous Classes', ur: 'سابقہ کلاسز' },
  'history.previousMarks': { en: 'Previous Marks', ur: 'سابقہ نمبرات' },
  'history.emptyTitle': {
    en: 'No previous class transfers recorded',
    ur: 'کوئی سابقہ کلاس منتقلی درج نہیں ہے',
  },
  'history.viewMarksheet': { en: 'View Marksheet', ur: 'مارک شیٹ دیکھیں' },
  'history.showBreakdown': { en: 'Subject Breakdown', ur: 'مضامین کی تفصیل' },
  'history.noExamsInClass': {
    en: 'No saved exams in this class period',
    ur: 'اس کلاس میں کوئی محفوظ امتحان موجود نہیں',
  },
  'profile.detailsTitle': { en: 'Details', ur: 'تفصیلات' },
  'profile.syllabusTitle': { en: 'Syllabus Progress', ur: 'نصاب کی پیش رفت' },
  'profile.allExamsSummary': { en: 'All Exams Summary', ur: 'تمام امتحانات کا خلاصہ' },
  'profile.enterMarks': { en: 'Enter Marks', ur: 'نمبر درج کریں' },
  'profile.reasonLabel': { en: 'Reason / Note (Optional)', ur: 'وجہ / نوٹ (اختیاری)' },
  'profile.reasonPlaceholder': {
    en: 'e.g. Fee overdue, irregular attendance, left mid-term...',
    ur: 'مثلاً غیر حاضری، فیس بقایا، یا رخصت کی وجہ...',
  },
  'profile.updateStatus': { en: 'Save Status', ur: 'حیثیت محفوظ کریں' },
  'profile.saveDetails': { en: 'Save Details', ur: 'تفصیلات محفوظ کریں' },
  'profile.suspendedNotice': {
    en: 'This student is suspended and excluded from active rosters and official merit rankings.',
    ur: 'یہ طالب علم معطل ہے اور فعال فہرست اور میرٹ لسٹ سے خارج ہے۔',
  },
  'profile.archivedNotice': {
    en: 'This student is archived and excluded from active rosters, fee KPIs, and merit rankings.',
    ur: 'یہ طالب علم آرکائیو شدہ ہے اور فعال فہرست اور میرٹ لسٹ سے خارج ہے۔',
  },
  'profile.monthlyBase': { en: 'Monthly Base', ur: 'ماہانہ بنیاد' },
  'profile.autoCollect': { en: 'Auto-Collect', ur: 'آٹو کلیکٹ' },
  'profile.pendingBalance': { en: 'Pending Balance', ur: 'واجب الادا رقم' },
  'profile.recordPay': { en: '+ Pay', ur: '+ فیس جمع کریں' },
  'profile.paymentHistory': { en: 'Payment History', ur: 'فیس کی ادائیگی کی تاریخ' },

  // Exam Basis & Subjects
  'exam.monthly': { en: 'Monthly Exam', ur: 'ماہانہ امتحان' },
  'exam.sixMonth': { en: 'Semester / Six-Month Exam', ur: 'سمسٹر / ششماہی امتحان' },
  'exam.yearly': { en: 'Annual / Yearly Exam', ur: 'سالانہ امتحان' },
  'exam.cardMonthly': { en: 'Monthly Marks Card', ur: 'ماہانہ نمبرات کارڈ' },
  'exam.cardSemester': { en: 'Semester Marks Card', ur: 'سمسٹر نمبرات کارڈ' },
  'exam.cardAnnual': { en: 'Annual Marks Card', ur: 'سالانہ نمبرات کارڈ' },
  'exam.shortMonthly': { en: 'Monthly', ur: 'ماہانہ' },
  'exam.shortSemester': { en: 'Semester', ur: 'سمسٹر' },
  'exam.shortAnnual': { en: 'Annual', ur: 'سالانہ' },
  'exam.basis': { en: 'Exam Basis', ur: 'امتحان کی قسم' },
  'exam.type': { en: 'Exam Type', ur: 'امتحان کی نوعیت' },
  'exam.date': { en: 'Exam Date', ur: 'تاریخِ امتحان' },
  'exam.status': { en: 'Status', ur: 'حالت' },
  'exam.period': { en: 'Period (From → Till)', ur: 'مدت (از ← تا)' },
  'exam.draft': { en: 'Draft', ur: 'مسودہ' },
  'exam.published': { en: 'Published', ur: 'شائع شدہ' },
  'exam.pending': { en: 'Pending', ur: 'زیرِ التوا' },
  'exam.recorded': { en: 'Recorded', ur: 'درج شدہ' },
  'exam.quranQaida': { en: 'Quran & Qaida', ur: 'قرآن و قاعدہ' },
  'exam.quranSubtotal': { en: 'Quran & Qaida Subtotal', ur: 'قرآن و قاعدہ کل' },
  'exam.firstAssessment': { en: 'First Assessment', ur: 'پہلا جائزہ' },
  'exam.firstAssessmentTotal': { en: 'First Assessment Total', ur: 'پہلا جائزہ کل' },
  'exam.secondAssessment': { en: 'Second Assessment', ur: 'دوسرا جائزہ' },
  'exam.adayegi': { en: 'Adayegi', ur: 'ادائیگی' },
  'exam.adayigi': { en: 'Adayigi', ur: 'ادائیگی' },
  'exam.rawanee': { en: 'Rawanee', ur: 'روانی' },
  'exam.rawani': { en: 'Rawani', ur: 'روانی' },
  'exam.lehja': { en: 'Lehja', ur: 'لہجہ' },
  'exam.tajweedQawaid': { en: 'Tajweed & Qawaid', ur: 'تجوید و قواعد' },
  'exam.makharij': { en: 'Makharij', ur: 'مخارج' },
  'exam.deeniyaat': { en: 'Deeniyaat', ur: 'دینیات' },
  'exam.deeniyat': { en: 'Deeniyat', ur: 'دینیات' },
  'exam.attendance': { en: 'Attendance', ur: 'حاضری' },
  'template.customizeTitle': { en: 'Customize Exam Fields & Out-Of Marks', ur: 'امتحانی خانے اور کل نمبرات کی ترتیب' },
  'template.customizeSubtitle': {
    en: 'Rename assessment headers and subjects, edit max marks, reorder, add extra fields, or reset to default.',
    ur: 'جائزے کے عنوانات اور مضامین بدلیں، کل نمبرات مقرر کریں، ترتیب دیں یا ڈیفالٹ پر بحال کریں۔',
  },
  'template.customizeButton': { en: 'Customize Exam Fields', ur: 'امتحانی خانے ترتیب دیں' },
  'template.customizeCompact': { en: 'Customize Fields', ur: 'خانے ترتیب دیں' },
  'template.groupHeaderLabel': { en: 'Section Header Label', ur: 'سیکشن کا عنوان' },
  'template.subtotalLabel': { en: 'Subtotal Column Label', ur: 'ذیلی کل کا عنوان' },
  'template.attendanceLabel': { en: 'Attendance Section Label', ur: 'حاضری سیکشن کا عنوان' },
  'template.attendanceOutOf': { en: 'Attendance Out Of', ur: 'حاضری کل نمبرات' },
  'template.addField': { en: 'Add Field', ur: 'نیا فیلڈ شامل کریں' },
  'template.resetDefault': { en: 'Reset to Default', ur: 'ڈیفالٹ پر بحال کریں' },
  'template.confirmReset': {
    en: 'Reset headers and fields to the standard 300-mark default? Historical saved exams stay untouched.',
    ur: 'کیا آپ عنوانات اور فیلڈز کو معیاری 300 نمبرات کے ڈیفالٹ پر بحال کرنا چاہتے ہیں؟ پرانے نتائج محفوظ رہیں گے۔',
  },
  'template.confirmResetBtn': { en: 'Confirm Reset', ur: 'بحالی کی تصدیق کریں' },
  'template.saveTemplate': { en: 'Save Field Template', ur: 'ٹیمپلیٹ محفوظ کریں' },
  'template.overallTotal': { en: 'Overall Total', ur: 'مجموعی کل' },
  'template.totalOutOf': { en: 'Total Out Of', ur: 'کل نمبرات' },
  'template.moveUp': { en: 'Move up', ur: 'اوپر لے جائیں' },
  'template.moveDown': { en: 'Move down', ur: 'نیچے لے جائیں' },
  'template.minOneField': { en: 'Keep at least one field in this section', ur: 'اس سیکشن میں کم از کم ایک فیلڈ رکھنا ضروری ہے' },
  'template.fieldName': { en: 'Field Name', ur: 'فیلڈ کا نام' },
  'template.maxMarks': { en: 'Max Marks', ur: 'کل نمبرات' },
  'exam.remarks': { en: 'Remarks', ur: 'کیفیت' },
  'exam.overallRemark': { en: 'Overall Remark', ur: 'مجموعی کیفیت' },
  'exam.teacherRemark': { en: 'Teacher remark...', ur: 'استاد کی رائے / کیفیت...' },
  'exam.quranSyllabus': { en: 'Quran / Qaida Syllabus', ur: 'قرآن و قاعدہ نصاب' },
  'exam.deeniyaatSyllabus': { en: 'Deeniyaat Syllabus', ur: 'دینیات نصاب' },
  'exam.workingDays': { en: 'Working Days', ur: 'کل ایامِ کار' },
  'exam.presentDays': { en: 'Present Days', ur: 'حاضری کے دن' },
  'exam.absentDays': { en: 'Absent Days', ur: 'غیر حاضری' },
  'exam.rate': { en: 'Rate', ur: 'تناسب' },
  'exam.grandTotal': { en: 'Grand Total', ur: 'مجموعی نمبر' },
  'exam.saveMarks': { en: 'Save Marks', ur: 'نمبر محفوظ کریں' },

  // Result Card
  'result.officialCardTitle': { en: 'OFFICIAL ACADEMIC RESULT CARD', ur: 'سرکاری تعلیمی نتیجہ کارڈ' },
  'result.studentName': { en: 'Student Name', ur: 'نام طالب علم' },
  'result.fatherName': { en: "Father's Name", ur: 'ولدیت' },
  'result.rollNo': { en: 'Roll No.', ur: 'رول نمبر' },
  'result.quranMemorised': { en: 'Quran Memorised / Studied', ur: 'حفظ / ناظرہ مقدار' },
  'result.totalAttendance': { en: 'Total Attendance', ur: 'کل حاضری' },
  'result.marksTableTitle': { en: 'Examination Marks', ur: 'امتحانی نمبرات' },
  'result.academicPerformance': { en: 'Academic Performance', ur: 'تعلیمی کارکردگی' },
  'result.maxMarks': { en: 'Max Marks', ur: 'کل نمبرات' },
  'result.colSubject': { en: 'Subject / Component', ur: 'مضمون / جزو' },
  'result.colObtained': { en: 'Obtained', ur: 'حاصل کردہ' },
  'result.colOutOf': { en: 'Out Of', ur: 'کل' },
  'result.colMarks': { en: 'Marks', ur: 'نمبرات' },
  'result.colPct': { en: '%', ur: 'فیصد' },
  'result.colStatus': { en: 'Result', ur: 'نتیجہ' },
  'result.colRemarks': { en: 'Remarks', ur: 'کیفیت' },
  'result.colRank': { en: 'Rank', ur: 'مقام' },
  'result.colCard': { en: 'Card', ur: 'کارڈ' },
  'result.colActions': { en: 'Actions', ur: 'اقدامات' },
  'result.passed': { en: 'Passed', ur: 'کامیاب' },
  'result.failed': { en: 'Failed', ur: 'ناکام' },
  'result.grade': { en: 'Grade', ur: 'درجہ' },
  'result.percentage': { en: 'Percentage', ur: 'فیصد' },
  'result.result': { en: 'Result', ur: 'نتیجہ' },
  'result.officialRank': { en: 'Official Rank', ur: 'مقام / پوزیشن' },
  'result.withheld': { en: 'Withheld', ur: 'روکا گیا' },
  'result.rankWithheldNote': {
    en: 'Actual marks and grade are shown below. Official rank is withheld until eligibility criteria are satisfied.',
    ur: 'حقیقی نمبرات اور گریڈ نیچے درج ہیں۔ اہلیت مکمل ہونے تک سرکاری پوزیشن روکی گئی ہے۔',
  },
  'result.signaturesTitle': { en: 'Official Verification & Signatures', ur: 'سرکاری تصدیق و دستخط' },
  'result.sigTeacher': { en: 'Class Teacher', ur: 'کلاس ٹیچر' },
  'result.sigTeacher1': { en: 'Class Teacher 1', ur: 'کلاس ٹیچر ۱' },
  'result.sigTeacher2': { en: 'Class Teacher 2', ur: 'کلاس ٹیچر ۲' },
  'result.sigController': { en: 'Controller of Exams', ur: 'ناظم امتحانات' },
  'result.sigHead': { en: 'Head of Maktab', ur: 'مہتمم مکتب' },
  'result.marksGradeScale': { en: 'Marks & Grade Scale', ur: 'نمبرات و درجہ بندی کا پیمانہ' },
  'result.officialRecordFooter': {
    en: 'Ihya-ul-Makatib Khrew · Official Academic Record',
    ur: 'احیاء المکاتب کھریو · سرکاری تعلیمی ریکارڈ',
  },
  'result.totalDaysLabel': { en: 'Total Days', ur: 'کل ایام' },
  'result.presentLabel': { en: 'Present', ur: 'حاضر' },
  'result.absentLabel': { en: 'Absent', ur: 'غیر حاضر' },
  'result.attTotalShort': { en: 'Total Days', ur: 'کل ایام' },
  'result.attPresentShort': { en: 'Present', ur: 'حاضر' },
  'result.attAbsentShort': { en: 'Absent', ur: 'غیر حاضر' },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS;

export function getTranslation(locale: Locale, key: TranslationKey, fallback?: string): string {
  const entry = TRANSLATIONS[key];
  if (!entry) return fallback ?? key;
  return entry[locale] || entry.en || fallback || key;
}

/**
 * Translates common subject/exam terms (e.g. "Quran & Qaida — Adayegi") cleanly in Urdu UI.
 */
export function translateDynamicTerm(text: string, locale: Locale): string {
  if (locale === 'en' || !text) return text;
  const lower = text.toLowerCase();
  if (lower === 'first assessment') return TRANSLATIONS['exam.firstAssessment'].ur;
  if (lower === 'first assessment total' || lower === '1st assess. total') {
    return TRANSLATIONS['exam.firstAssessmentTotal'].ur;
  }
  if (lower === 'second assessment') return TRANSLATIONS['exam.secondAssessment'].ur;
  if (lower === 'adayigi') return TRANSLATIONS['exam.adayigi'].ur;
  if (lower === 'rawani') return TRANSLATIONS['exam.rawani'].ur;
  if (lower === 'tajweed & qawaid' || lower === 'first assessment — tajweed & qawaid') {
    return lower.includes('—')
      ? `${TRANSLATIONS['exam.firstAssessment'].ur} — ${TRANSLATIONS['exam.tajweedQawaid'].ur}`
      : TRANSLATIONS['exam.tajweedQawaid'].ur;
  }
  if (lower === 'deeniyat') return TRANSLATIONS['exam.deeniyat'].ur;
  if (lower === 'adayegi' || lower === 'quran & qaida — adayegi') {
    return lower.includes('—')
      ? `${TRANSLATIONS['exam.quranQaida'].ur} — ${TRANSLATIONS['exam.adayegi'].ur}`
      : TRANSLATIONS['exam.adayegi'].ur;
  }
  if (lower === 'rawanee' || lower === 'quran & qaida — rawanee') {
    return lower.includes('—')
      ? `${TRANSLATIONS['exam.quranQaida'].ur} — ${TRANSLATIONS['exam.rawanee'].ur}`
      : TRANSLATIONS['exam.rawanee'].ur;
  }
  if (lower === 'lehja' || lower === 'quran & qaida — lehja') {
    return lower.includes('—')
      ? `${TRANSLATIONS['exam.quranQaida'].ur} — ${TRANSLATIONS['exam.lehja'].ur}`
      : TRANSLATIONS['exam.lehja'].ur;
  }
  if (lower === 'makharij' || lower === 'quran & qaida — makharij') {
    return lower.includes('—')
      ? `${TRANSLATIONS['exam.quranQaida'].ur} — ${TRANSLATIONS['exam.makharij'].ur}`
      : TRANSLATIONS['exam.makharij'].ur;
  }
  if (lower === 'deeniyaat') return TRANSLATIONS['exam.deeniyaat'].ur;
  if (lower === 'quran & qaida') return TRANSLATIONS['exam.quranQaida'].ur;
  if (lower === 'attendance') return TRANSLATIONS['exam.attendance'].ur;
  if (lower === 'monthly exam') return TRANSLATIONS['exam.monthly'].ur;
  if (
    lower === '6-month exam' ||
    lower === 'semester / 6-month exam' ||
    lower === 'semester / six-month exam'
  ) {
    return TRANSLATIONS['exam.sixMonth'].ur;
  }
  if (lower === 'yearly exam' || lower === 'annual / yearly exam') return TRANSLATIONS['exam.yearly'].ur;
  if (lower === 'monthly marks card') return TRANSLATIONS['exam.cardMonthly'].ur;
  if (lower === 'semester marks card') return TRANSLATIONS['exam.cardSemester'].ur;
  if (lower === 'annual marks card') return TRANSLATIONS['exam.cardAnnual'].ur;
  if (lower === 'monthly') return TRANSLATIONS['exam.shortMonthly'].ur;
  if (lower === 'semester') return TRANSLATIONS['exam.shortSemester'].ur;
  if (lower === 'annual') return TRANSLATIONS['exam.shortAnnual'].ur;
  return text;
}
