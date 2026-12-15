import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setAccessToken } from '@/lib/api-client';
import { PhotoGallery } from './PhotoGallery';

const photos = [
  { id: 'photo-1', contentType: 'image/jpeg' },
  { id: 'photo-2', contentType: 'image/webp' },
];

function renderGallery(attachments) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <PhotoGallery attachments={attachments} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), ...utils };
}

beforeEach(() => {
  URL.createObjectURL = jest.fn(() => 'blob:photo');
  URL.revokeObjectURL = jest.fn();
});

describe('PhotoGallery', () => {
  it('loads photos with the access token and opens one full size in a dialog', async () => {
    const bytes = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
    setAccessToken('access-token');
    globalThis.fetch = jest.fn(async () => ({ ok: true, status: 200, blob: async () => bytes }));
    const { user, unmount } = renderGallery(photos);

    expect(await screen.findByRole('img', { name: 'Photo 1' })).toHaveAttribute('src', 'blob:photo');
    expect(fetch).toHaveBeenCalledWith(
      '/api/attachments/photo-1',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer access-token' }),
      }),
    );

    await user.click(await screen.findByRole('button', { name: 'Open photo 2' }));

    const dialog = await screen.findByRole('dialog', { name: 'Photo 2' });
    expect(await within(dialog).findByRole('img', { name: 'Photo 2' })).toHaveAttribute(
      'src',
      'blob:photo',
    );
    // The full view reuses the downloaded photo.
    expect(fetch).toHaveBeenCalledTimes(2);

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(URL.createObjectURL.mock.calls.length);
  });

  it('marks a photo that could not be loaded', async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: false,
      status: 404,
      json: async () => ({ error: { code: 'ATTACHMENT_NOT_FOUND', message: 'Photo not found' } }),
    }));
    renderGallery(photos.slice(0, 1));

    expect(
      await screen.findByRole('img', { name: 'Photo 1 could not be loaded' }),
    ).toBeInTheDocument();
  });

  it('renders nothing without photos', () => {
    const { container } = renderGallery([]);
    expect(container).toBeEmptyDOMElement();
  });
});
