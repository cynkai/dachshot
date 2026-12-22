interface Named {
  name: string;
  lastModified: number;
}

/**
 * Puts files into the order in which they were probably taken. The names of screenshots contain a
 * number or a time. Some phones hand out random names instead, and then the date of the file is better.
 */
export function inNaturalOrder<T extends Named>(files: T[]): T[] {
  const stem = (f: T): string => f.name.replace(/\.\w+$/, '');
  const start = (f: T): string => stem(f).replace(/\d.*$/, '');
  const names = new Set(files.map(stem));
  if (names.size === files.length && files.every((f) => start(f) === start(files[0]))) {
    return [...files].sort((a, b) => stem(a).localeCompare(stem(b), 'en', { numeric: true }));
  }
  const times = new Set(files.map((f) => f.lastModified));
  return times.size === files.length ? [...files].sort((a, b) => a.lastModified - b.lastModified) : files;
}
