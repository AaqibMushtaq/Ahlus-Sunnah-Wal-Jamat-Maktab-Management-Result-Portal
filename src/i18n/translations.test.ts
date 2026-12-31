import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LOCALE_STORAGE_KEY,
  applyDocumentLocale,
  readStoredLocale,
} from '@/context/LanguageContext';
import {
  TRANSLATIONS,
  getTranslation,
  translateDynamicTerm,
  type TranslationKey,
} from '@/i18n/translations';

describe('Bilingual i18n & RTL Urdu support', () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  let store: Map<string, string>;
  let docElementMock: { lang: string; dir: string };

  beforeEach(() => {
    store = new Map<string, string>();
    docElementMock = { lang: 'en', dir: 'ltr' };
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { documentElement: docElementMock },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
          clear: () => {
            store.clear();
          },
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: originalDocument,
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: originalWindow,
    });
  });

  it('defaults to English (en, ltr) and toggles cleanly to Urdu (ur, rtl) with persistence', () => {
    expect(readStoredLocale()).toBe('en');

    applyDocumentLocale('ur');
    expect(docElementMock.lang).toBe('ur');
    expect(docElementMock.dir).toBe('rtl');
    expect(store.get(LOCALE_STORAGE_KEY)).toBe('ur');
    expect(readStoredLocale()).toBe('ur');

    applyDocumentLocale('en');
    expect(docElementMock.lang).toBe('en');
    expect(docElementMock.dir).toBe('ltr');
    expect(store.get(LOCALE_STORAGE_KEY)).toBe('en');
  });

  it('has non-empty English and Urdu translations for every defined dictionary key', () => {
    const keys = Object.keys(TRANSLATIONS) as TranslationKey[];
    expect(keys.length).toBeGreaterThan(50);

    for (const key of keys) {
      const enVal = getTranslation('en', key);
      const urVal = getTranslation('ur', key);
      expect(typeof enVal).toBe('string');
      expect(enVal.trim().length).toBeGreaterThan(0);
      expect(typeof urVal).toBe('string');
      expect(urVal.trim().length).toBeGreaterThan(0);
    }
  });

  it('handles unknown/missing translation keys safely without throwing or returning undefined', () => {
    const fallbackVal = getTranslation('ur', 'unknown.nonexistent.key' as TranslationKey, 'Fallback Label');
    expect(fallbackVal).toBe('Fallback Label');

    const keyEcho = getTranslation('en', 'unknown.raw.key' as TranslationKey);
    expect(keyEcho).toBe('unknown.raw.key');
  });

  it('translates dynamic subject and exam component names into Urdu accurately', () => {
    expect(translateDynamicTerm('First Assessment', 'ur')).toBe('پہلا جائزہ');
    expect(translateDynamicTerm('First Assessment Total', 'ur')).toBe('پہلا جائزہ کل');
    expect(translateDynamicTerm('1st Assess. Total', 'ur')).toBe('پہلا جائزہ کل');
    expect(translateDynamicTerm('Second Assessment', 'ur')).toBe('دوسرا جائزہ');
    expect(translateDynamicTerm('Adayigi', 'ur')).toBe('ادائیگی');
    expect(translateDynamicTerm('Rawani', 'ur')).toBe('روانی');
    expect(translateDynamicTerm('Tajweed & Qawaid', 'ur')).toBe('تجوید و قواعد');
    expect(translateDynamicTerm('Deeniyat', 'ur')).toBe('دینیات');
    expect(translateDynamicTerm('Adayegi', 'ur')).toBe('ادائیگی');
    expect(translateDynamicTerm('Quran & Qaida — Rawanee', 'ur')).toBe('قرآن و قاعدہ — روانی');
    expect(translateDynamicTerm('Deeniyaat', 'ur')).toBe('دینیات');
    expect(translateDynamicTerm('Attendance', 'ur')).toBe('حاضری');
    expect(translateDynamicTerm('Adayigi', 'en')).toBe('Adayigi');
    expect(translateDynamicTerm('Monthly Marks Card', 'ur')).toBe('ماہانہ نمبرات کارڈ');
    expect(translateDynamicTerm('Semester Marks Card', 'ur')).toBe('سمسٹر نمبرات کارڈ');
    expect(translateDynamicTerm('Annual Marks Card', 'ur')).toBe('سالانہ نمبرات کارڈ');
    expect(translateDynamicTerm('Semester / Six-Month Exam', 'ur')).toBe('سمسٹر / ششماہی امتحان');
    expect(translateDynamicTerm('Semester / 6-Month Exam', 'ur')).toBe('سمسٹر / ششماہی امتحان');
    expect(translateDynamicTerm('Annual / Yearly Exam', 'ur')).toBe('سالانہ امتحان');
    expect(translateDynamicTerm('Custom Seerah Field', 'ur')).toBe('Custom Seerah Field');
  });

  it('includes complete English and Urdu keys for class transfer, delete confirmation, and class history', () => {
    const requiredKeys: TranslationKey[] = [
      'common.delete',
      'exam.monthly',
      'exam.sixMonth',
      'exam.yearly',
      'exam.cardMonthly',
      'exam.cardSemester',
      'exam.cardAnnual',
      'exam.shortMonthly',
      'exam.shortSemester',
      'exam.shortAnnual',
      'exam.type',
      'result.rollNo',
      'result.academicPerformance',
      'result.maxMarks',
      'result.colObtained',
      'result.colOutOf',
      'result.colStatus',
      'result.signaturesTitle',
      'result.sigTeacher1',
      'result.sigTeacher2',
      'result.sigController',
      'result.sigHead',
      'result.marksGradeScale',
      'result.officialRecordFooter',
      'result.totalDaysLabel',
      'result.presentLabel',
      'result.absentLabel',
      'result.attTotalShort',
      'result.attPresentShort',
      'result.attAbsentShort',
      'exam.firstAssessment',
      'exam.firstAssessmentTotal',
      'exam.secondAssessment',
      'exam.adayigi',
      'exam.rawani',
      'exam.tajweedQawaid',
      'exam.deeniyat',
      'template.customizeTitle',
      'template.customizeSubtitle',
      'template.customizeButton',
      'template.groupHeaderLabel',
      'template.subtotalLabel',
      'template.attendanceLabel',
      'template.attendanceOutOf',
      'template.addField',
      'template.resetDefault',
      'template.confirmReset',
      'template.confirmResetBtn',
      'template.saveTemplate',
      'template.overallTotal',
      'template.totalOutOf',
      'template.moveUp',
      'template.moveDown',
      'template.minOneField',
      'dir.transferClass',
      'dir.deleteStudent',
      'transfer.title',
      'transfer.targetClass',
      'transfer.reason',
      'transfer.transferType',
      'transfer.promotion',
      'transfer.demotion',
      'transfer.transferredBadge',
      'transfer.available',
      'transfer.promotionNote',
      'transfer.demotionNote',
      'transfer.confirmPromotion',
      'transfer.confirmDemotion',
      'transfer.demotedFromLabel',
      'transfer.promotedFromLabel',
      'delete.title',
      'delete.confirmPermanentBtn',
      'profile.tabClassHistory',
      'history.previousClasses',
      'history.previousMarks',
      'history.viewMarksheet',
      'restore.conflictNotice',
      'restore.restoreAsRollBtn',
      'class.deleteNotEnabledError',
      'fee.manual',
      'fee.auto',
      'fee.monthlyBase',
      'fee.autoCollect',
      'fee.savePlan',
      'fee.previewAfterSave',
      'sessions.title',
      'sessions.manageSessions',
      'sessions.addSession',
      'sessions.editSession',
      'sessions.deleteSession',
      'sessions.archiveSession',
      'sessions.restoreSession',
      'sessions.setActive',
      'sessions.setAsActive',
      'app.noActiveSession',
      'app.noSession',
      'common.change',
      'sessions.archiveInstead',
      'sessions.changeSession',
      'sessions.assignSession',
      'sessions.allSessions',
      'sessions.noSessionFilter',
      'sessions.leaveNoSession',
      'sessions.moveStudentsTo',
      'sessions.assignAllToSession',
      'sessions.noSessionBanner',
      'sessions.detachNotice',
      'dir.selectClassPlaceholder',
      'dir.invalidClassError',
      'dir.enrollingIntoHint',
      'delete.fkBlockedError',
    ];
    for (const k of requiredKeys) {
      expect(getTranslation('en', k).trim().length).toBeGreaterThan(0);
      expect(getTranslation('ur', k).trim().length).toBeGreaterThan(0);
    }
    expect(getTranslation('en', 'transfer.title')).toBe('Transfer Class');
    expect(getTranslation('en', 'transfer.targetClass')).toBe('Target Class');
    expect(getTranslation('en', 'class.deleteNotEnabledError')).not.toMatch(/\.sql/i);
    expect(getTranslation('ur', 'class.deleteNotEnabledError')).not.toMatch(/\.sql/i);
  });
});
