/*
 * LaTeX math written by agents ($\leftrightarrow$, $O(n^2)$, \(a \leq b\)...) as plain HTML text:
 * known commands become Unicode symbols, ^ and _ become <sup>/<sub>. No math layout engine: agents use math
 * almost only for symbols. Input is untrusted: every character of the output is escaped, the only tags are ours.
 */

/** `command:symbol` pairs, by group */
const SYMBOL_TABLE = [
   // arrows
   'leftrightarrow:↔ rightarrow:→ to:→ leftarrow:← gets:← Rightarrow:⇒ Leftarrow:⇐ Leftrightarrow:⇔ iff:⇔',
   'implies:⇒ longrightarrow:⟶ longleftarrow:⟵ mapsto:↦ uparrow:↑ downarrow:↓ updownarrow:↕ nearrow:↗',
   'searrow:↘',
   // relations
   'leq:≤ le:≤ geq:≥ ge:≥ neq:≠ ne:≠ approx:≈ equiv:≡ sim:∼ simeq:≃ cong:≅ propto:∝ ll:≪ gg:≫ in:∈ notin:∉',
   'ni:∋ subset:⊂ subseteq:⊆ supset:⊃ supseteq:⊇ perp:⊥ parallel:∥',
   // operators
   'times:× cdot:· div:÷ pm:± mp:∓ ast:∗ star:⋆ circ:∘ bullet:• oplus:⊕ otimes:⊗ cup:∪ cap:∩ setminus:∖',
   'wedge:∧ land:∧ vee:∨ lor:∨ neg:¬ lnot:¬ sum:∑ prod:∏ int:∫ partial:∂ nabla:∇ sqrt:√',
   // misc
   'infty:∞ emptyset:∅ varnothing:∅ forall:∀ exists:∃ nexists:∄ ldots:… dots:… cdots:⋯ vdots:⋮ ddots:⋱',
   'prime:′ degree:° angle:∠ checkmark:✓ top:⊤ bot:⊥ lfloor:⌊ rfloor:⌋ lceil:⌈ rceil:⌉ langle:⟨ rangle:⟩',
   'vert:| mid:| Vert:‖',
   // greek
   'alpha:α beta:β gamma:γ delta:δ epsilon:ε varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ iota:ι kappa:κ',
   'lambda:λ mu:μ nu:ν xi:ξ pi:π rho:ρ sigma:σ tau:τ upsilon:υ phi:φ varphi:φ chi:χ psi:ψ omega:ω Gamma:Γ',
   'Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ Omega:Ω'
];

const SYMBOLS: Record<string, string> = {
   ...Object.fromEntries(SYMBOL_TABLE.join(' ').split(' ').map(pair => pair.split(':'))),
   quad: '\u2003',
   qquad: '\u2003\u2003'
};

/** Commands whose argument is shown as is */
const TEXT_COMMANDS = new Set(['text', 'textrm', 'textbf', 'textit', 'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt', 'operatorname', 'boldsymbol', 'mbox']);
/** Size and layout commands without visible output */
const IGNORED = new Set(['left', 'right', 'big', 'Big', 'bigl', 'bigr', 'Bigl', 'Bigr', 'displaystyle', 'limits', 'nolimits']);

const htmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => htmlEntities[c]);

class Reader {
   private pos = 0;
   private readonly src: string;

   constructor (src: string) {
      this.src = src;
   }

   get done () {
      return this.pos >= this.src.length;
   }

   /** A {group} or the next single element */
   argument (): string {
      this.skipSpaces();
      if (this.src[this.pos] === '{') return this.group();
      if (this.src[this.pos] === '\\') return this.command();
      return this.done ? '' : escapeHtml(this.src[this.pos++]);
   }

   private skipSpaces () {
      while (this.src[this.pos] === ' ') this.pos++;
   }

   private group (): string {
      this.pos++; // {
      let html = '';
      while (!this.done && this.src[this.pos] !== '}') html += this.element();
      this.pos++; // }
      return html;
   }

   private command (): string {
      this.pos++; // backslash
      const name = /^[a-zA-Z]+/.exec(this.src.slice(this.pos))?.[0];
      if (!name) {
         // \{ \} \% \$ \_ \& \# give the character; \, \; \: \! \  are spaces
         const char = this.src[this.pos++] ?? '';
         return ',;: !'.includes(char) ? (char === '!' ? '' : ' ') : escapeHtml(char);
      }
      this.pos += name.length;
      if (TEXT_COMMANDS.has(name)) return this.argument();
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
         const num = this.argument();
         return `${num}/${this.argument()}`;
      }
      if (name === 'sqrt' && this.src[this.pos] === '{') return `√(${this.argument()})`;
      if (IGNORED.has(name)) return '';
      return SYMBOLS[name] ?? escapeHtml(`\\${name}`);
   }

   element (): string {
      const char = this.src[this.pos];
      if (char === '\\') return this.command();
      if (char === '{') return this.group();
      if (char === '^' || char === '_') {
         this.pos++;
         const tag = char === '^' ? 'sup' : 'sub';
         return `<${tag}>${this.argument()}</${tag}>`;
      }
      this.pos++;
      return escapeHtml(char);
   }
}

/** HTML of a LaTeX math expression (inline text, symbols in Unicode) */
export function latexToHtml (src: string): string {
   const reader = new Reader(src.trim());
   let html = '';
   while (!reader.done) html += reader.element();
   return html;
}
