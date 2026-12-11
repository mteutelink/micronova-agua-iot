export function evaluateFormula(
  formula: string | undefined,
  value: number,
): number {
  if (!formula || formula === 'x') return value;
  const input = formula.replace(/Mod\b/g, '%').replace(/\s/g, '');
  const tokens =
    input.match(/\d+(?:\.\d+)?|#|>=|<=|==|!=|[+*/%(),<>-]|[A-Za-z]+/g) ?? [];
  if (tokens.join('') !== input || tokens.length > 256)
    throw Error('Unsupported formula');
  let i = 0;

  const read = (token: string) => {
    if (tokens[i++] !== token) throw Error('Invalid formula');
  };

  function atom(): number {
    const token = tokens[i++];
    if (token === '#') return value;
    if (token === '-') return -atom();
    if (token === '+') return atom();
    if (token === '(') {
      const n = expression();
      read(')');
      return n;
    }
    if (token === 'int') {
      read('(');
      const n = expression();
      read(')');
      return Math.trunc(n);
    }
    if (token === 'IF') {
      read('(');
      const condition = expression();
      read(',');
      const yes = expression();
      read(',');
      const no = expression();
      read(')');
      return condition ? yes : no;
    }
    if (token && /^\d/.test(token)) return Number(token);
    throw Error('Unsupported formula token');
  }

  function product(): number {
    let n = atom();
    while (['*', '/', '%'].includes(tokens[i])) {
      const op = tokens[i++],
        b = atom();
      n = op === '*' ? n * b : op === '/' ? n / b : n % b;
    }
    return n;
  }

  function sum(): number {
    let n = product();
    while (['+', '-'].includes(tokens[i])) {
      const op = tokens[i++],
        b = product();
      n = op === '+' ? n + b : n - b;
    }
    return n;
  }

  function expression(): number {
    const a = sum(),
      op = tokens[i];
    if (!['<', '>', '<=', '>=', '==', '!='].includes(op)) return a;
    i++;
    const b = sum();
    return Number(
      op === '<'
        ? a < b
        : op === '>'
          ? a > b
          : op === '<='
            ? a <= b
            : op === '>='
              ? a >= b
              : op === '=='
                ? a === b
                : a !== b,
    );
  }

  const result = expression();
  if (i !== tokens.length || !Number.isFinite(result))
    throw Error('Invalid formula');
  return result;
}
