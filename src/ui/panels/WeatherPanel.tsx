/**
 * The weather, which Victor cannot tell you.
 *
 * The brief names weather as an example of a floating panel, so the panel
 * exists and says what it would need. It does not show a temperature, because
 * there is nothing to show one from: no weather provider is configured, no key
 * exists for one, and Victor has no location to ask about.
 *
 * A panel that filled this in from the model would be the worst version of
 * this feature. A language model will produce a confident, plausible,
 * completely invented forecast for any place you name, and a number in a box
 * with a degree sign after it is indistinguishable from a measurement - which
 * is the one thing a readout must never be.
 *
 * What is here instead is what it would take. When a provider is added this
 * file becomes the panel that reads it, and nothing else has to change.
 */
export function WeatherPanel() {
  return (
    <div className="hx-sys">
      <p className="hx-sys__absent">No weather provider is connected.</p>
      <div className="hx-sys__row">
        <span className="hx-sys__label">Needs</span>
        <span className="hx-sys__value hx-sys__value--long">
          A weather service and a key for it
        </span>
      </div>
      <div className="hx-sys__row">
        <span className="hx-sys__label">And</span>
        <span className="hx-sys__value hx-sys__value--long">
          A location to ask about
        </span>
      </div>
      <p className="hx-sys__caveat">
        Victor will not ask a language model for a forecast. It would answer, and the answer
        would be invented.
      </p>
    </div>
  );
}
