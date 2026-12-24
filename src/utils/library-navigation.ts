export function handleLibraryBack(folder: string, resetFolder: () => void): boolean {
  if (folder === 'all') return false;
  resetFolder();
  return true;
}
