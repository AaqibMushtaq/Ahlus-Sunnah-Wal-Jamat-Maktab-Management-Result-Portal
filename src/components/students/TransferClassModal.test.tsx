import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LanguageProvider } from '@/context/LanguageContext';
import { getTranslation } from '@/i18n/translations';
import { createInitialDatabase } from '@/lib/seedData';
import type { MaktabClass, Student } from '@/types/database';
import { TransferClassModal } from './TransferClassModal';
import {
  buildTransferSubmitArgs,
  createInitialTransferDraft,
  transferModalReducer,
} from './transferModalState';

function decodeHtml(html: string): string {
  return html
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

describe('TransferClassModal — Promotion / Demotion Radio Controls & Behavior', () => {
  const db = createInitialDatabase();
  const session = db.sessions[0];
  const classes: MaktabClass[] = [
    { ...db.classes[0], id: 'cls-1', name: 'Class 1 - Qaida', isArchived: false },
    { ...db.classes[0], id: 'cls-2', name: 'Class 2 - Nazra', isArchived: false },
  ];
  const studentInClass1: Student = {
    ...db.students[0],
    id: 'st-c1',
    studentCode: 'ASWJ-2026-0001',
    rollNumber: '1',
    fullName: 'Ikhlas Riyaz',
    classId: 'cls-1',
    sessionId: session.id,
    status: 'active',
    archived: false,
  };
  const studentInClass2: Student = {
    ...studentInClass1,
    id: 'st-c2',
    rollNumber: '1',
    classId: 'cls-2',
  };

  it('renders Transfer Class modal with Promotion & Demotion radio buttons, emerald note, and Confirm Promotion submit button', () => {
    const html = decodeHtml(
      renderToStaticMarkup(
        <LanguageProvider initialLocale="en">
          <TransferClassModal
            open={true}
            onClose={() => {}}
            student={studentInClass1}
            classes={classes}
            sessions={db.sessions}
            students={[studentInClass1]}
            onConfirmTransfer={() => ({ ok: true })}
          />
        </LanguageProvider>
      )
    );

    expect(html).toContain('Transfer Class');
    expect(html).not.toContain('Transfer to Next Class');
    expect(html).toContain('Target Class');
    expect(html).not.toContain('Previous Class');
    expect(html).not.toContain('Confirm Transfer');

    // Both compact inline radio inputs render cleanly
    expect(html).toMatch(
      /<input(?=[^>]*type="radio")(?=[^>]*name="transferType")(?=[^>]*value="promoted")(?=[^>]*checked="")[^>]*>/
    );
    expect(html).toMatch(
      /<input(?=[^>]*type="radio")(?=[^>]*name="transferType")(?=[^>]*value="demoted")[^>]*>/
    );
    expect(html).toContain('Transfer Type');
    expect(html).toContain('Promotion');
    expect(html).toContain('Demotion');

    // Helper line + submit button for Promotion
    expect(html).toContain("No 'Transferred' tag will be shown.");
    expect(html).toContain('Confirm Promotion');
  });

  it('renders Demotion radio selected with amber helper and Confirm Demotion submit button when moving to a lower class, including Urdu RTL', () => {
    const enHtml = decodeHtml(
      renderToStaticMarkup(
        <LanguageProvider initialLocale="en">
          <TransferClassModal
            open={true}
            onClose={() => {}}
            student={studentInClass2}
            classes={classes}
            sessions={db.sessions}
            students={[studentInClass2]}
            onConfirmTransfer={() => ({ ok: true })}
          />
        </LanguageProvider>
      )
    );

    expect(enHtml).toMatch(
      /<input(?=[^>]*type="radio")(?=[^>]*name="transferType")(?=[^>]*value="demoted")(?=[^>]*checked="")[^>]*>/
    );
    expect(enHtml).toContain("Student will be tagged 'Transferred' in Directory & Profile.");
    expect(enHtml).toContain('Confirm Demotion');

    const urHtml = decodeHtml(
      renderToStaticMarkup(
        <LanguageProvider initialLocale="ur">
          <TransferClassModal
            open={true}
            onClose={() => {}}
            student={studentInClass2}
            classes={classes}
            sessions={db.sessions}
            students={[studentInClass2]}
            onConfirmTransfer={() => ({ ok: true })}
          />
        </LanguageProvider>
      )
    );

    expect(urHtml).toContain('dir="rtl"');
    expect(urHtml).toContain(getTranslation('ur', 'transfer.title'));
    expect(urHtml).toContain(getTranslation('ur', 'transfer.transferType'));
    expect(urHtml).toContain(getTranslation('ur', 'transfer.promotion'));
    expect(urHtml).toContain(getTranslation('ur', 'transfer.demotion'));
    expect(urHtml).toContain(getTranslation('ur', 'transfer.demotionNote'));
    expect(urHtml).toContain(getTranslation('ur', 'transfer.confirmDemotion'));
  });

  it('toggles submit state, helper note, and submitted transferType on manual radio override without resetting when other fields change', () => {
    const initial = createInitialTransferDraft({
      student: studentInClass1,
      activeClasses: classes,
      scopedSessions: db.sessions,
      students: [studentInClass1],
      todayIso: '2026-12-29',
    });

    expect(initial.targetClassId).toBe('cls-2');
    expect(initial.transferType).toBe('promoted');
    expect(
      getTranslation('en', initial.transferType === 'demoted' ? 'transfer.confirmDemotion' : 'transfer.confirmPromotion')
    ).toBe('Confirm Promotion');

    // Manual override to Demotion even for Class 1 -> Class 2
    let draft = transferModalReducer(initial, {
      type: 'SET_TRANSFER_TYPE',
      transferType: 'demoted',
    });
    expect(draft.transferType).toBe('demoted');
    expect(draft.reason).toBe('Class Demotion');
    expect(
      getTranslation('en', draft.transferType === 'demoted' ? 'transfer.demotionNote' : 'transfer.promotionNote')
    ).toBe("Student will be tagged 'Transferred' in Directory & Profile.");
    expect(
      getTranslation('en', draft.transferType === 'demoted' ? 'transfer.confirmDemotion' : 'transfer.confirmPromotion')
    ).toBe('Confirm Demotion');

    // Editing roll number, date, and session must NOT reset the manual radio override
    draft = transferModalReducer(draft, { type: 'SET_ROLL_NUMBER', rollNumber: '5' });
    draft = transferModalReducer(draft, { type: 'SET_TRANSFER_DATE', transferDate: '2026-12-30' });
    draft = transferModalReducer(draft, {
      type: 'SET_TARGET_SESSION',
      targetSessionId: session.id,
      student: studentInClass1,
      students: [studentInClass1],
      activeClasses: classes,
    });
    expect(draft.transferType).toBe('demoted');

    const demotedPayload = buildTransferSubmitArgs(draft, studentInClass1);
    expect(demotedPayload.options.transferType).toBe('demoted');
    expect(demotedPayload.newRollNumber).toBe('1'); // resolved roll from target session change, while transferType stays demoted

    // Manual toggle back to Promotion
    draft = transferModalReducer(draft, { type: 'SET_TRANSFER_TYPE', transferType: 'promoted' });
    const promotedPayload = buildTransferSubmitArgs(draft, studentInClass1);
    expect(promotedPayload.options.transferType).toBe('promoted');
    expect(promotedPayload.options.reason).toBe('Annual Promotion');
  });
});
