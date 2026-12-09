import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { resizeImage } from '@/lib/image';
import { mockApi } from '@/test/mock-api';
import { ok } from '@/test/pos-fixtures';
import { PhotoPicker } from './PhotoPicker';

// jsdom has no canvas, so image resizing is mocked.
jest.mock('@/lib/image', () => ({
  ...jest.requireActual('@/lib/image'),
  resizeImage: jest.fn(),
}));

const resized = new Blob(['webp-bytes'], { type: 'image/webp' });
const LABEL = 'Photos (receipt, bank slip)';

const photoFile = (name = 'receipt.jpg') => new File(['raw'], name, { type: 'image/jpeg' });

function uploadRoute() {
  let count = 0;
  return () => {
    count += 1;
    return ok({ attachment: { id: `photo-${count}`, contentType: 'image/webp', size: 10 } }, 201);
  };
}

function renderPicker() {
  const onChange = jest.fn();
  function Harness() {
    const [value, setValue] = useState([]);
    return (
      <PhotoPicker
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
      />
    );
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <Harness />
    </QueryClientProvider>,
  );
  return { onChange, user: userEvent.setup() };
}

beforeEach(() => {
  resizeImage.mockResolvedValue(resized);
  URL.createObjectURL = jest.fn(() => 'blob:photo');
  URL.revokeObjectURL = jest.fn();
});

describe('PhotoPicker', () => {
  it('resizes and uploads a chosen photo, shows its thumbnail, and removes it', async () => {
    const fetchMock = mockApi({ 'POST /api/attachments': uploadRoute() });
    const { user, onChange } = renderPicker();
    const file = photoFile();

    await user.upload(screen.getByLabelText(LABEL), file);

    expect(await screen.findByRole('img', { name: 'Photo 1' })).toHaveAttribute('src', 'blob:photo');
    expect(resizeImage).toHaveBeenCalledWith(file);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/attachments',
      expect.objectContaining({
        method: 'POST',
        body: resized,
        headers: expect.objectContaining({ 'Content-Type': 'image/webp' }),
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith([{ id: 'photo-1', contentType: 'image/webp' }]);
    // The thumbnail shows the uploaded bytes, so nothing is downloaded again.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledWith(resized);

    await user.click(screen.getByRole('button', { name: 'Remove photo 1' }));

    expect(screen.queryByRole('img', { name: 'Photo 1' })).not.toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo');
  });

  it('shows an upload error and adds nothing', async () => {
    mockApi({
      'POST /api/attachments': {
        status: 400,
        body: { error: { code: 'UNSUPPORTED_IMAGE', message: 'Upload a WebP, AVIF, PNG, or JPEG image' } },
      },
    });
    const { user, onChange } = renderPicker();

    await user.upload(screen.getByLabelText(LABEL), photoFile());

    expect(await screen.findByRole('alert')).toHaveTextContent('Upload a WebP, AVIF, PNG, or JPEG image');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('keeps at most 5 photos', async () => {
    mockApi({ 'POST /api/attachments': uploadRoute() });
    const { user, onChange } = renderPicker();
    const files = Array.from({ length: 6 }, (_, index) => photoFile(`receipt-${index}.jpg`));

    await user.upload(screen.getByLabelText(LABEL), files);

    expect(await screen.findByRole('alert')).toHaveTextContent('You can add up to 5 photos.');
    expect(screen.getAllByRole('img')).toHaveLength(5);
    expect(onChange.mock.lastCall[0]).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Add photo' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(LABEL)).toBeDisabled();
  });
});
