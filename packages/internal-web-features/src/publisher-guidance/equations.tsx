import { createElement } from 'react';

const SAMPLE_MATHML = `<math>
  <mi>SE</mi>
  <mo>=</mo>
  <mfrac>
    <mi>SD</mi>
    <msqrt><mi>n</mi></msqrt>
  </mfrac>
</math>`;

const SAMPLE_SENTENCE =
  'The standard error (SE) is the standard deviation (SD) divided by the square root of the number of people (n).';

/** The sample equation, as the page shows it to a consumer. */
function SampleEquation() {
  return createElement(
    'math',
    { display: 'block' },
    createElement('mi', null, 'SE'),
    createElement('mo', null, '='),
    createElement(
      'mfrac',
      null,
      createElement('mi', null, 'SD'),
      createElement('msqrt', null, createElement('mi', null, 'n')),
    ),
  );
}

export function Equations() {
  return (
    <>
      <p className="govuk-body">
        You should always explain a calculation in words first. Many consumers will not be able to
        follow an equation on its own. You can use simple notation in a sentence, such as +/-, × or
        √. You do not need to write these symbols out in words.
      </p>
      <p className="govuk-body">
        If a calculation has fractions, powers or several steps, you can add an equation as well as
        the explanation. Add it as MathML, which is code that displays equations on web pages.
        Screen readers can read equations written in MathML.
      </p>
      <p className="govuk-body">
        Do not add an equation as an image, because screen readers cannot read it.
      </p>
      <p className="govuk-body">To add an equation:</p>
      <ol className="govuk-list govuk-list--number">
        <li>
          Create it in an equation editor that can copy or export MathML, such as the one in
          Microsoft Word
        </li>
        <li>
          Copy the equation as MathML
          <ul className="govuk-list govuk-list--bullet">
            <li>In Word, you may need to turn this on in the equation options first</li>
            <li>
              The code starts with <code className="fphd-code">&lt;math&gt;</code> and ends with{' '}
              <code className="fphd-code">&lt;/math&gt;</code>
            </li>
          </ul>
        </li>
        <li>Paste the code into the text box, on a new line</li>
        <li>Check how the equation looks under the text box</li>
        <li>Explain what each letter or symbol in the equation means</li>
      </ol>

      <h3 className="govuk-heading-m" id="equations-example">
        Example of an equation
      </h3>
      <h4 className="govuk-heading-s">What you enter</h4>
      <p className="govuk-body">{SAMPLE_SENTENCE}</p>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard */}
      <pre className="fphd-code-block" tabIndex={0}>
        <code>{SAMPLE_MATHML}</code>
      </pre>
      <h4 className="govuk-heading-s">How it looks</h4>
      <p className="govuk-body">{SAMPLE_SENTENCE}</p>
      <p className="govuk-body">
        <SampleEquation />
      </p>
    </>
  );
}
