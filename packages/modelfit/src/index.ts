/**
 * @hx/modelfit — will this model run on this machine, and which one should.
 *
 * Two questions, one package, because the second is built out of the first.
 * `assessFit` answers whether a given model will run here; `selectModel`
 * answers which of several carried on a drive to start. Both work from
 * measured specifications rather than from any name a machine reports about
 * itself, which is the whole argument of `select.ts`.
 *
 * Nothing here loads a model, downloads one or talks to a runtime. It is
 * arithmetic over a hardware profile and a declared catalogue, which is what
 * makes it testable without a machine of each kind to hand.
 */
export type { Quantisation, ModelFootprint, FitVerdict, FitAssessment } from './resources.js';
export {
  footprintFromName,
  estimateResidentBytes,
  assessFit,
  largestComfortableModel,
} from './resources.js';

export type { CatalogueEntry, BuildEntry, DriveCatalogue } from './catalogue.js';
export { footprintOf, catalogueBytes, buildFor } from './catalogue.js';

export type { DriveBudget, BudgetVerdict, BudgetAssessment } from './budget.js';
export { assessBudget } from './budget.js';

export type { ModelChoice, HostPlan, Headroom, SelectOptions } from './select.js';
export { selectModel, planForHost } from './select.js';

export type { RecommendedModel, Recommendation } from './recommend.js';
export { SHORTLIST, recommendFor, fetchCommand, carriedBytes } from './recommend.js';
