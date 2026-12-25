export const tableUrl = 'https://www.forestpolice.org/ttf/2.0/table.json';
const courseDomains = ['chaoxing.com', 'edu.cn', 'nbdlib.cn', 'hnsyu.net', 'gdhkmooc.com'];
const examDomain = 'zhihuishu.com';

// Keep the installer's permissions and runtime routing in sync. Some schools
// serve the same paths under a prefix on their own domain.
export const matches = [
  ...courseDomains.flatMap((domain) =>
    ['mycourse/stu', 'mooc2/work/dowork', 'exam-ans/exam'].map(
      (path) => `*://*.${domain}/*${path}*`,
    ),
  ),
  `*://*.${examDomain}/*stuExamWeb.html*`,
];

export const pages = {
  course: '学习通 · 课程首页',
  chapter: '学习通 · 章节学习',
  work: '学习通 · 作业',
  exam: '学习通 · 考试',
  zhs: '智慧树 · 答题',
};

export type Page = keyof typeof pages;

function belongsTo(host: string, domain: string) {
  return host === domain || host.endsWith(`.${domain}`);
}

export function identifyPage(url: URL): Page | null {
  if (!['https:', 'http:'].includes(url.protocol)) return null;
  const { hostname, pathname } = url;
  if (belongsTo(hostname, examDomain)) {
    return /\/stuExamWeb\.html\/?$/.test(pathname) ? 'zhs' : null;
  }
  if (!courseDomains.some((domain) => belongsTo(hostname, domain))) return null;
  if (pathname.includes('/mycourse/studentstudy')) return 'chapter';
  if (pathname.includes('/mooc2/work/dowork')) return 'work';
  if (pathname.includes('/exam-ans/exam')) return 'exam';
  if (/\/mycourse\/stu\/?$/.test(pathname) && url.searchParams.has('courseid')) return 'course';
  return null;
}

export function isCourseImage(url: URL, origin: string) {
  if (url.username || url.password) return false;
  if (url.origin === origin) return ['blob:', 'https:', 'http:'].includes(url.protocol);
  return (
    url.protocol === 'https:' &&
    !url.port &&
    ['chaoxing.com', examDomain].some((domain) => belongsTo(url.hostname, domain))
  );
}
