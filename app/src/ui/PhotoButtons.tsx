import { Capacitor } from '@capacitor/core'
import { Camera, CameraErrorCode, MediaTypeSelection } from '@capacitor/camera'
import { Camera as CameraIcon, Image as ImageIcon } from 'lucide-react'
import Icon from './Icon'
import { buttonClass } from './styles'

const button = buttonClass('plain')
// A label holding a hidden file input: the ring shows when the input has keyboard focus.
const labelButton = `${button} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink`

/**
 * Take a photo or choose one. In a browser: file inputs (the camera one asks
 * for the back camera). In the store app: the device camera and gallery
 * through the Camera plugin, since a file input there depends on the
 * phone's web view. Either way onPick gets the image as a Blob; cancelling
 * picks nothing.
 */
export default function PhotoButtons({ takeLabel, chooseLabel, onPick, onError }: {
  takeLabel: string
  chooseLabel: string
  onPick(photo: Blob): void
  onError(e: unknown): void
}) {
  if (Capacitor.isNativePlatform()) {
    const run = (get: () => Promise<string | undefined>) => async () => {
      try {
        const webPath = await get()
        if (webPath) onPick(await (await fetch(webPath)).blob())
      } catch (e) {
        if (!isCancel(e)) onError(e)
      }
    }
    return (
      <>
        <button type="button" className={button} data-testid="photo-camera"
          onClick={run(async () => (await Camera.takePhoto({ quality: 85, correctOrientation: true, editable: 'no' })).webPath)}>
          <Icon icon={CameraIcon} />{takeLabel}
        </button>
        <button type="button" className={button} data-testid="photo-file"
          onClick={run(async () => (await Camera.chooseFromGallery({
            mediaType: MediaTypeSelection.Photo, allowMultipleSelection: false, editable: 'no',
          })).results[0]?.webPath)}>
          <Icon icon={ImageIcon} />{chooseLabel}
        </button>
      </>
    )
  }
  return (
    <>
      <label className={labelButton}>
        <Icon icon={CameraIcon} />{takeLabel}
        <input type="file" accept="image/*" capture="environment" className="sr-only" data-testid="photo-camera"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f) }} />
      </label>
      <label className={labelButton}>
        <Icon icon={ImageIcon} />{chooseLabel}
        <input type="file" accept="image/*" className="sr-only" data-testid="photo-file"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f) }} />
      </label>
    </>
  )
}

function isCancel(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code
  return code === CameraErrorCode.TakePhotoCancelled || code === CameraErrorCode.ChooseMediaCancelled
}
