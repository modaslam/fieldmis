/** The optional mark from the client config (set at build time). */
const logo: string = import.meta.env.VITE_BRAND_LOGO ?? ''

/** The mark: the client's logo when the config gives one, else the accent square with the ledger rule. */
export default function BrandMark({ large = false }: { large?: boolean }) {
  const size = large ? 'size-10' : 'size-8'
  if (logo) return <img src={logo} alt="" className={`${size} shrink-0 rounded-lg object-contain`} />
  return (
    <span aria-hidden="true" className={`relative inline-block shrink-0 rounded-lg bg-accent ${size}`}>
      <span className="absolute inset-x-[25%] top-[32%] h-[35%] border-t-2 border-b-3 border-double border-surface" />
    </span>
  )
}
