import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/**
 * Automated Old-vs.-New Code Verification Gate.
 * Exits non-zero if known regressions, duplicate modals, stale error mappings,
 * avatar reintroductions, Cloudflare _redirects hazards, modified 001-009 migrations,
 * leaked secrets, or missing EN/Urdu translations are detected.
 */

const FORBIDDEN_PATTERNS_NOTE = ['jknglvnhtfctibplhqev'].join('');

export function readTextSafe(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function collectFiles(dirPath, extensions, result = []) {
  if (!fs.existsSync(dirPath)) return result;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git' || entry.name === '.temp') {
      continue;
    }
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, extensions, result);
    } else if (!extensions || extensions.some((ext) => entry.name.endsWith(ext))) {
      result.push(full);
    }
  }
  return result;
}

function extractFunctionSlice(source, signatureStart, linesLimit = 70) {
  const idx = source.indexOf(signatureStart);
  if (idx === -1) return '';
  return source.slice(idx).split(/\r?\n/).slice(0, linesLimit).join('\n');
}

export function evaluateSourceChecks(input) {
  const {
    supabaseService = '',
    portalContext = '',
    studentsPage = '',
    studentProfilePage = '',
    studentResultPage = '',
    deleteStudentModal = '',
    transferClassModal = '',
    translationsSource = '',
    existingRedirectsPaths = [],
    modifiedBaseMigrations = [],
    scannedFiles = [],
  } = input;

  const errors = [];

  // 1. Entity-aware FK / 23503 error mapping check (never emit "Cannot delete class" for students/sessions)
  const deleteStudentServiceSlice = extractFunctionSlice(
    supabaseService,
    'export async function deleteStudentSupabase',
    45
  );
  if (deleteStudentServiceSlice) {
    if (/Cannot delete class/i.test(deleteStudentServiceSlice)) {
      errors.push('Forbidden "Cannot delete class" wording found inside deleteStudentSupabase.');
    }
    if (
      deleteStudentServiceSlice.includes('formatPostgresConflictError') &&
      !/formatPostgresConflictError\([^)]*student/i.test(deleteStudentServiceSlice)
    ) {
      errors.push('deleteStudentSupabase must pass explicit { entity: "student" } to formatPostgresConflictError.');
    }
  }

  const deleteStudentContextSlice = extractFunctionSlice(portalContext, 'const deleteStudent = useCallback', 65);
  if (deleteStudentContextSlice && /Cannot delete class/i.test(deleteStudentContextSlice)) {
    errors.push('Forbidden "Cannot delete class" wording found inside PortalContext deleteStudent handler.');
  }
  if (/Cannot delete class/i.test(deleteStudentModal)) {
    errors.push('Forbidden "Cannot delete class" wording found inside DeleteStudentModal.');
  }

  const deleteSessionServiceSlice = extractFunctionSlice(
    supabaseService,
    'export async function deleteAcademicSessionSupabase',
    35
  );
  if (deleteSessionServiceSlice) {
    if (/Cannot delete class/i.test(deleteSessionServiceSlice)) {
      errors.push('Forbidden "Cannot delete class" wording found inside deleteAcademicSessionSupabase.');
    }
    if (
      deleteSessionServiceSlice.includes('formatPostgresConflictError') &&
      !/formatPostgresConflictError\([^)]*session/i.test(deleteSessionServiceSlice)
    ) {
      errors.push('deleteAcademicSessionSupabase must pass explicit { entity: "session" } to formatPostgresConflictError.');
    }
  }

  const deleteSessionDetachSlice = extractFunctionSlice(
    supabaseService,
    'export async function deleteAcademicSessionWithDetachSupabase',
    55
  );
  if (
    deleteSessionDetachSlice &&
    deleteSessionDetachSlice.includes('formatPostgresConflictError') &&
    !/formatPostgresConflictError\([^)]*session/i.test(deleteSessionDetachSlice)
  ) {
    errors.push(
      'deleteAcademicSessionWithDetachSupabase must pass explicit { entity: "session" } to formatPostgresConflictError.'
    );
  }

  const deleteClassServiceSlice = extractFunctionSlice(
    supabaseService,
    'export async function deleteClassSupabase',
    35
  );
  if (
    deleteClassServiceSlice &&
    deleteClassServiceSlice.includes('formatPostgresConflictError') &&
    !/formatPostgresConflictError\([^)]*class/i.test(deleteClassServiceSlice)
  ) {
    errors.push('deleteClassSupabase must pass explicit { entity: "class" } to formatPostgresConflictError.');
  }

  // Also ensure formatPostgresConflictError supports entity scoping & mentions student/session messages
  const formatterSlice = extractFunctionSlice(
    supabaseService,
    'export function formatPostgresConflictError',
    85
  );
  if (formatterSlice) {
    if (!/entity\??:\s*/.test(formatterSlice) || !/students_delete|entity\s*===\s*['"]student['"]/.test(formatterSlice)) {
      errors.push('formatPostgresConflictError must accept explicit entity context for student/class/session 23503 errors.');
    }
  }

  // 2. Duplicate Transfer modal / unshared Student Delete modal check
  for (const [name, content] of [
    ['StudentsPage.tsx', studentsPage],
    ['StudentProfilePage.tsx', studentProfilePage],
    ['TransferClassModal.tsx', transferClassModal],
  ]) {
    if (/Transfer to Next Class/i.test(content)) {
      errors.push(`Stale "Transfer to Next Class" title found in ${name}; use shared TransferClassModal + i18n.`);
    }
  }
  if (studentsPage && !studentsPage.includes('<DeleteStudentModal')) {
    errors.push('StudentsPage.tsx must use shared <DeleteStudentModal />.');
  }
  if (studentProfilePage && !studentProfilePage.includes('<DeleteStudentModal')) {
    errors.push('StudentProfilePage.tsx must use shared <DeleteStudentModal />.');
  }

  // 2B. Ensure StudentsPage never silently falls back to classes[0] when adding a student
  if (studentsPage && /const\s+defaultClass\s*=\s*activeClasses\[0\]/.test(studentsPage)) {
    errors.push('StudentsPage.tsx must NOT silently default Add Student classId to activeClasses[0].');
  }

  // 3. Avatar / Student photo UI check (avatar-free rule)
  for (const [name, content] of [
    ['StudentsPage.tsx', studentsPage],
    ['StudentProfilePage.tsx', studentProfilePage],
    ['StudentResultPage.tsx', studentResultPage],
  ]) {
    if (/photoDataUrl|<input[^>]+type=["']file["'][^>]*photo|StudentPhoto/i.test(content)) {
      errors.push(`Student avatar or photo upload element detected in ${name} (must stay avatar-free).`);
    }
  }

  // 4. Cloudflare _redirects hazard
  if (existingRedirectsPaths.length > 0) {
    errors.push(
      `Forbidden Cloudflare _redirects artifact detected: ${existingRedirectsPaths.join(', ')} (triggers code: 100324).`
    );
  }

  // 5. Immutable migrations 001-009
  if (modifiedBaseMigrations.length > 0) {
    errors.push(
      `Already-executed migrations 001-009 must NOT be modified: ${modifiedBaseMigrations.join(', ')}`
    );
  }

  // 6. Real secrets / blocked project ref scan
  for (const item of scannedFiles) {
    const rel = item.path.replace(/\\/g, '/');
    const isTestOrExample =
      /\.test\.[cm]?[jt]sx?$/.test(rel) || rel.endsWith('.env.example') || rel.endsWith('verify-code-gate.mjs');
    const lines = item.content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (line.includes('ghp_') || line.includes('github_pat_') || line.includes('BEGIN PRIVATE KEY')) {
        if (!isTestOrExample) {
          errors.push(`Secret pattern detected in ${rel}:${idx + 1}`);
        }
      }
      if (line.includes(FORBIDDEN_PATTERNS_NOTE) && !rel.includes('supabaseConfig.test.ts')) {
        if (!isTestOrExample) {
          errors.push(`Forbidden project ref reference found in ${rel}:${idx + 1}`);
        }
      }
      if (/sb_secret_[A-Za-z0-9_-]{6,}/.test(line)) {
        if (!isTestOrExample) {
          errors.push(`Live secret key token sb_secret_* found in ${rel}:${idx + 1}`);
        }
      } else if (line.includes('sb_secret_') && !rel.startsWith('docs/')) {
        const isValidatorGuard =
          rel.endsWith('src/lib/supabase.ts') && line.includes("startsWith('sb_secret_')");
        if (!isTestOrExample && !isValidatorGuard) {
          errors.push(`Secret key prefix sb_secret_ found in ${rel}:${idx + 1}`);
        }
      }
      if (/eyJhbGciOi[A-Za-z0-9_-]{10,}\./.test(line) && !isTestOrExample) {
        errors.push(`Potential hardcoded JWT detected in ${rel}:${idx + 1}`);
      }
      if (/@(gmail|yahoo|hotmail)\.com\b/i.test(line) && !isTestOrExample) {
        errors.push(`Hardcoded personal email detected in ${rel}:${idx + 1}`);
      }
    });
  }

  // 7. EN <-> Urdu translation key & placeholder parity check
  if (translationsSource) {
    const entryRegex =
      /'([^']+)'\s*:\s*\{\s*en:\s*(?:'((?:\\'|[^'])*)'|"((?:\\"|[^"])*)"),\s*ur:\s*(?:'((?:\\'|[^'])*)'|"((?:\\"|[^"])*)")/gs;
    let match;
    let parsedCount = 0;
    while ((match = entryRegex.exec(translationsSource)) !== null) {
      parsedCount += 1;
      const key = match[1];
      const enVal = match[2] ?? match[3] ?? '';
      const urVal = match[4] ?? match[5] ?? '';
      if (!enVal.trim() || !urVal.trim()) {
        errors.push(`Translation key "${key}" has empty EN or UR text.`);
      }
      const enVars = Array.from(enVal.matchAll(/\{([a-zA-Z0-9_]+)\}/g)).map((m) => m[1]).sort();
      const urVars = Array.from(urVal.matchAll(/\{([a-zA-Z0-9_]+)\}/g)).map((m) => m[1]).sort();
      if (JSON.stringify(enVars) !== JSON.stringify(urVars)) {
        errors.push(
          `Translation placeholder mismatch on "${key}": en=[${enVars.join(',')}] ur=[${urVars.join(',')}]`
        );
      }
    }
    if (parsedCount < 50) {
      errors.push(`Translation parser only matched ${parsedCount} keys; check syntax in src/i18n/translations.ts.`);
    }
  }

  return { ok: errors.length === 0, errors };
}

export function runRepoGate(rootDir = process.cwd()) {
  const relRead = (p) => {
    const full = path.join(rootDir, p);
    return fs.existsSync(full) ? readTextSafe(full) : '';
  };

  const existingRedirectsPaths = ['_redirects', 'public/_redirects', 'dist/_redirects'].filter((p) =>
    fs.existsSync(path.join(rootDir, p))
  );

  let modifiedBaseMigrations = [];
  try {
    const diffOut = execSync(
      'git status --porcelain -- "supabase/migrations/00[1-9]_*.sql"',
      { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    );
    modifiedBaseMigrations = diffOut
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    // Skip git status check if git is unavailable in an isolated test sandbox
  }

  const scanTargets = [
    ...collectFiles(path.join(rootDir, 'src'), ['.ts', '.tsx', '.js', '.jsx', '.css']),
    ...collectFiles(path.join(rootDir, 'supabase', 'migrations'), ['.sql']),
    ...collectFiles(path.join(rootDir, 'supabase', 'functions'), ['.ts']),
    ...collectFiles(path.join(rootDir, 'docs'), ['.md']),
    ...['.env.example', 'wrangler.jsonc']
      .map((f) => path.join(rootDir, f))
      .filter((f) => fs.existsSync(f)),
  ];

  const scannedFiles = scanTargets.map((full) => ({
    path: path.relative(rootDir, full),
    content: readTextSafe(full),
  }));

  const res = evaluateSourceChecks({
    supabaseService: relRead('src/lib/supabaseService.ts'),
    portalContext: relRead('src/context/PortalContext.tsx'),
    studentsPage: relRead('src/pages/StudentsPage.tsx'),
    studentProfilePage: relRead('src/pages/StudentProfilePage.tsx'),
    studentResultPage: relRead('src/pages/StudentResultPage.tsx'),
    deleteStudentModal: relRead('src/components/students/DeleteStudentModal.tsx'),
    transferClassModal: relRead('src/components/students/TransferClassModal.tsx'),
    translationsSource: relRead('src/i18n/translations.ts'),
    existingRedirectsPaths,
    modifiedBaseMigrations,
    scannedFiles,
  });

  return res;
}

const isCliEntry =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCliEntry) {
  const result = runRepoGate();
  if (!result.ok) {
    console.error('❌ Old-vs.-New Verification Gate FAILED:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log('✅ Old-vs.-New Verification Gate PASSED (all checks clean).');
}
