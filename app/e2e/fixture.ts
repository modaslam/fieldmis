// The demo data the tests run against, for the project FIELDMIS_CONFIG names
// (feeding when unset). Every name a test looks for comes from here, so the
// same tests run against any configuration that has a demo file.
import { personaPlace, readDemo, resolveProject, topOf, type Persona } from '../../config/project'

export const project = resolveProject()
export const demo = readDemo(project)

const field = personaPlace(demo, 'field')
const field2 = personaPlace(demo, 'field2')
const top = topOf(demo, field)
const top2 = topOf(demo, field2)

export const fx = {
  project: project.name,
  /** The field user's reporting place, and the top-level place above it. */
  fieldPlace: field.name,
  top: top.name,
  topCurrency: top.currency_code!,
  topZone: top.timezone!,
  /** The second field user's top-level place: another language, currency and time zone. */
  top2Currency: top2.currency_code!,
  top2Zone: top2.timezone!,
  top2CurrencyShown: new RegExp(demo.e2e.second_currency_shown),
  /** The role the field user has: the one the admin gives a new field user. */
  fieldRole: demo.users.find((u) => u.persona === 'field')!.role,
  hasPersona: (p: Persona) => demo.users.some((u) => u.persona === p),
  ...demo.e2e,
}
