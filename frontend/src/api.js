export async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('The local server is unavailable. Check that the backend is running.');
  }
  if (!response.ok) {
    throw new Error(
      data.detail?.message ||
        'This request could not be completed. Check your selection and try again.',
    );
  }
  return data;
}
