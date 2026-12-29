import { memo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  ChevronDown,
  CircleCheck,
  Clock3,
  CloudCheck,
  CodeXml,
  FileText,
  Lightbulb,
  Mic,
  Play,
  Plus,
  SlidersHorizontal,
  SquareTerminal,
  Target,
  Terminal,
  TrendingUp,
} from 'lucide-react'
import { Brand, ThemeButton } from './ui'
import { languages, type Language } from './api'

const sections = [
  ['how-it-works', 'How it works'],
  ['workspace', 'Workspace'],
  ['feedback', 'Feedback'],
  ['faq', 'FAQ'],
]

const Wave = memo(function Wave({ right = false }: { right?: boolean }) {
  const id = right ? 'wave-right' : 'wave-left'
  return (
    <svg
      className={'wave-art ' + (right ? 'right' : 'left')}
      viewBox="0 0 620 380"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id}>
          <stop stopColor="#ff652a" stopOpacity=".45" />
          <stop offset=".28" stopColor="#ff8850" />
          <stop offset=".56" stopColor="#ff692b" stopOpacity=".72" />
          <stop offset="1" stopColor="#ff6823" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g stroke={'url(#' + id + ')'}>
        {Array.from({ length: 60 }, (_, i) => {
          const t = i / 59
          const y = right ? 133 : 118
          return (
            <path
              key={i}
              strokeWidth={i % 5 === 0 ? 1.2 : 0.75}
              opacity={0.17 + 0.42 * (1 - t)}
              d={`M -30 ${y + t * 190} C ${62 + 55 * t} ${-40 + t * 365} ${118 + 37 * t} ${82 + t * 170} ${195 + 65 * t} ${205 - 18 * t} S ${350 + t * 50} ${350 - t * 170} 640 ${302 - t * 55}`}
            />
          )
        })}
      </g>
    </svg>
  )
})

const programs: Record<Language, string> = {
  python: `n, target = map(int, input().split())
nums = list(map(int, input().split()))

seen = {}
for i, x in enumerate(nums):
    need = target - x
    if need in seen:
        print(seen[need], i)
        break
    seen[x] = i`,
  cpp: `#include <iostream>
#include <unordered_map>
using namespace std;

int main() {
    int n, target, x;
    cin >> n >> target;
    unordered_map<int, int> seen;
    for (int i = 0; i < n; i++) {
        cin >> x;
        if (seen.count(target - x)) {
            cout << seen[target - x] << " " << i;
            break;
        }
        seen[x] = i;
    }
}`,
  java: `import java.util.*;
class Main {
    public static void main(String[] args) {
        Scanner in = new Scanner(System.in);
        int n = in.nextInt(), target = in.nextInt();
        Map<Integer, Integer> seen = new HashMap<>();
        for (int i = 0; i < n; i++) {
            int x = in.nextInt();
            if (seen.containsKey(target - x)) {
                System.out.println(seen.get(target - x) + " " + i);
                break;
            }
            seen.put(x, i);
        }
    }
}`,
  kotlin: `fun main() {
    val (n, target) = readLine()!!.split(" ").map { it.toInt() }
    val nums = readLine()!!.split(" ").map { it.toInt() }
    val seen = mutableMapOf<Int, Int>()
    for (i in 0 until n) {
        val x = nums[i]
        val other = seen[target - x]
        if (other != null) {
            println("$other $i")
            break
        }
        seen[x] = i
    }
}`,
}
const keywords = new Set(
  'for in if break using int class public static void import fun val new until namespace'.split(' ')
)

function ExampleCode({ lang }: { lang: Language }) {
  return (
    <pre className="example-code">
      {programs[lang].split('\n').map((line, i) => (
        <code key={i}>
          {line.split(/(\b\w+\b|"[^"]*"|[=+<>-])/g).map((token, j, tokens) => {
            const color = keywords.has(token)
              ? 'kw'
              : tokens[j + 1]?.startsWith('(')
                ? 'fn'
                : /^[=+<>-]$/.test(token)
                  ? 'op'
                  : token.startsWith('"')
                    ? 'str'
                    : /^\w/.test(token)
                      ? 'val'
                      : ''
            return (
              <span key={j} className={color}>
                {token}
              </span>
            )
          })}
        </code>
      ))}
    </pre>
  )
}
const samples = [
  { input: '4 9\n2 7 11 15', output: '0 1' },
  { input: '3 6\n3 2 3', output: '0 2' },
]
const prompts = [
  'How would you find a matching pair without checking every combination?',
  'What information would you store as you move through the array?',
  'How would your approach change if the input were sorted?',
]

function WorkspacePreview() {
  const [lang, setLang] = useState<Language>('python')
  const [prompt, setPrompt] = useState(0)
  const [sample, setSample] = useState(0)
  const [output, setOutput] = useState('')
  // The public preview runs just this example, without opening an interview or executing visitor code.
  function runExample() {
    const [, target, ...numbers] = samples[sample].input.split(/\s+/).map(Number)
    const seen = new Map<number, number>()
    for (const [i, number] of numbers.entries()) {
      const other = seen.get(target - number)
      if (other !== undefined) return setOutput(other + ' ' + i)
      seen.set(number, i)
    }
  }
  const [reading, read] = useState(false)
  return (
    <section id="workspace" className="preview-frame" aria-label="Interactive example interview">
      <div className="preview">
        <div className="preview-top">
          <div className="interviewer">
            <span className="audio-icon">
              <AudioLines />
            </span>
            AI interviewer
            <span className="sound" aria-hidden="true">
              {[6, 11, 17, 9, 23, 13, 7, 16, 26, 15, 9, 14, 7, 4, 10, 6, 3].map((h, i) => (
                <i key={i} style={{ height: h }} />
              ))}
            </span>
          </div>
          <div className="timer">
            <Clock3 />
            26:14
          </div>
          <div className="preview-actions">
            <span>Preview</span>
            <a href="#feedback">
              View feedback <ArrowUpRight />
            </a>
          </div>
        </div>
        <div className="mobile-switch">
          <button aria-pressed={reading} onClick={() => read(true)}>
            Problem
          </button>
          <button aria-pressed={!reading} onClick={() => read(false)}>
            Code &amp; tests
          </button>
        </div>
        <div className={'example-panes ' + (reading ? 'reading' : 'writing')}>
          <div className="work-panel example-problem">
            <div className="panel-head">
              <FileText />
              Problem<small>30 min</small>
            </div>
            <div className="problem-copy">
              <h2>Pair of indices</h2>
              <p>Find two distinct positions whose values add up to the target. Exactly one pair exists.</p>
              <h3>Example</h3>
              <div className="sample">
                <div>
                  <small>Input</small>
                  <pre>{samples[sample].input}</pre>
                </div>
                <div>
                  <small>Expected</small>
                  <pre>{samples[sample].output}</pre>
                </div>
              </div>
              <aside className="coach">
                <b>
                  <AudioLines />
                  AI interviewer
                </b>
                <p aria-live="polite">{prompts[prompt]}</p>
                <button onClick={() => setPrompt((prompt + 1) % prompts.length)}>
                  Next question <ArrowRight />
                </button>
              </aside>
            </div>
          </div>
          <div className="example-right">
            <div className="work-panel">
              <div className="panel-head file">
                <CodeXml />
                Code
                <label className="lang-picker">
                  <select
                    value={lang}
                    aria-label="Example language"
                    onChange={(e) => {
                      setLang(e.target.value as Language)
                      setOutput('')
                    }}
                  >
                    {Object.entries(languages).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                </label>
                <small>
                  <CloudCheck />
                  Saved · v4
                </small>
              </div>
              <ExampleCode lang={lang} />
              <div className="editor-foot">
                <span>Example solution</span>
                <button className="btn primary run" onClick={runExample}>
                  <Play fill="currentColor" />
                  Run example
                </button>
              </div>
            </div>
            <div className="work-panel example-tests">
              <div className="panel-head">
                <Terminal />
                Test cases
                <div className="case-tabs">
                  {samples.map((_, i) => (
                    <button
                      key={i}
                      aria-pressed={sample === i}
                      onClick={() => {
                        setOutput('')
                        setSample(i)
                      }}
                    >
                      Sample {i + 1}
                    </button>
                  ))}
                </div>
                <small aria-live="polite">
                  {output && (
                    <span className="good">
                      <CircleCheck />
                      {output === samples[sample].output ? 'Passed' : 'Check output'}
                    </span>
                  )}
                </small>
              </div>
              <div className="output">
                <div>
                  <small>Input</small>
                  <pre>{samples[sample].input}</pre>
                </div>
                <div>
                  <small>Expected</small>
                  <pre>{samples[sample].output}</pre>
                </div>
                <div>
                  <small>Output</small>
                  <pre>{output || '—'}</pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

const guide = [
  [
    SlidersHorizontal,
    'Set up your round',
    'Choose a 30-minute standard problem or a 45-minute advanced one. Pick your language and check your mic.',
  ],
  [
    Mic,
    'Talk through your code',
    'Ask questions, explain your decisions, and run tests as you go. Finish early to discuss a follow-up.',
  ],
  [
    Target,
    'Review your feedback',
    'See what went well and what to work on. Revisit your final code and test runs alongside the feedback.',
  ],
] as const
const questions = (local: boolean) => [
  [
    'How often can I practice?',
    local
      ? 'Practice as often as you like. ChatGPT plan limits still apply when you use ChatGPT.'
      : 'You get one interview each week. Your allowance resets on Monday at 00:00 UTC. Practice shows the next reset in your local time.',
  ],
  [
    'Which programming languages can I use?',
    'Choose Python, C++, Java, or Kotlin. Write a complete program that reads standard input and prints the requested output.',
  ],
  ['Do I need a microphone?', 'Only live voice requires a microphone. You can check it before starting.'],
  [
    'What if I lose my connection?',
    'Return to Practice and choose Resume interview. Your last saved code will be there. The clock keeps running while you’re away, and your last saved draft is submitted when time runs out.',
  ],
  [
    'When does the timer start?',
    local
      ? 'The timer starts when the problem appears.'
      : 'The timer starts when the problem appears. Previewing the workspace and checking your microphone won’t use your weekly interview.',
  ],
]

type Props = { enter: () => void; local: boolean; signedIn: boolean; busy: boolean; alert: ReactNode }

export function Landing({ enter, local, signedIn, busy, alert }: Props) {
  const entry = local || signedIn ? 'Open practice' : 'Sign in with Google'
  return (
    <div className="landing" id="top">
      <header className="site-header">
        <div className="header-inner">
          <a href="#top">
            <Brand />
          </a>
          <nav className="top-links" aria-label="Main">
            {sections.map(([id, title]) => (
              <a key={id} href={'#' + id}>
                {title}
              </a>
            ))}
          </nav>
          <div className="header-actions">
            <ThemeButton />
            <button className="btn secondary enter" disabled={busy} onClick={enter}>
              {entry}
              <ArrowUpRight />
            </button>
          </div>
        </div>
      </header>
      {alert}
      <main>
        <div className="showcase">
          <section className="hero">
            <div className="art">
              <Wave />
              <Wave right />
            </div>
            <div className="hero-copy">
              <div className="eyebrow">
                <AudioLines />
                AI mock interviews
              </div>
              <h1>
                Coding interviews,
                <br />
                <span>{local ? 'at your own pace.' : 'practiced out loud.'}</span>
              </h1>
              <p>
                {local
                  ? 'Practice independently or use your ChatGPT plan for a text interview and personalized feedback.'
                  : 'Solve coding problems, talk through your approach with a live AI interviewer, and get feedback on every round.'}
              </p>
              <div className="hero-actions">
                <button className="btn primary" disabled={busy} onClick={enter}>
                  Start practicing <ArrowRight />
                </button>
                <a className="btn secondary" href="#workspace">
                  <SquareTerminal />
                  Explore workspace
                </a>
              </div>
            </div>
          </section>
          <WorkspacePreview />
        </div>
        <section className="content-block" id="how-it-works">
          <span className="overline">How it works</span>
          <h2>One round, from setup to feedback.</h2>
          <div className="guide">
            {guide.map(([Icon, title, body], i) => (
              <article key={title}>
                <div>
                  <Icon />
                  <span>0{i + 1}</span>
                </div>
                <h3>{title}</h3>
                <p>
                  {local && i === 0 ? 'Choose your interview mode, duration and programming language.' : body}
                </p>
              </article>
            ))}
          </div>
        </section>
        <section className="content-block split-content" id="feedback">
          <div>
            <span className="overline">Interview feedback</span>
            <h2>Know what to practice next.</h2>
            <p>
              Review your problem solving, communication, code quality, complexity analysis, and testing. Each
              round stays in your history with your code and results.
            </p>
            <button className="text-btn" onClick={enter} disabled={busy}>
              Start practicing <ArrowRight />
            </button>
          </div>
          <article className="example-report surface">
            <div>
              <span>Sample feedback</span>
              <span>Pair of indices</span>
            </div>
            <h3>
              <TrendingUp />
              Problem solving <span>9 / 10</span>
            </h3>
            <p>You stored each value as you went. That let you find a pair in a single pass.</p>
            <h3>
              <Lightbulb />
              Practice next
            </h3>
            <p>
              Explain why you check for a match before storing the current value. Try a target of 6 with two
              3s.
            </p>
          </article>
        </section>
        <section className="content-block split-content" id="faq">
          <div>
            <span className="overline">FAQ</span>
            <h2>Common questions</h2>
          </div>
          <div>
            {questions(local).map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <Plus />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer>
        <a href="#top">
          <Brand />
        </a>
        <a href="#top">
          Back to top <ArrowUp />
        </a>
      </footer>
    </div>
  )
}
