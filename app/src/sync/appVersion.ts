/** This build's version, from app/package.json: sent with every push so the
 *  server can say when it is too old (app_setting min_app_version). */
export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION ?? '0.0.0'
