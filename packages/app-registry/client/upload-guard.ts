/** Ask before leaving only while the browser has work to finish. Release before any success redirect or reload. */
export async function protectUpload<T>(work: () => Promise<T>): Promise<T> {
  const confirmLeave = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = true;
  };
  window.addEventListener('beforeunload', confirmLeave);
  try {
    return await work();
  } finally {
    window.removeEventListener('beforeunload', confirmLeave);
  }
}
