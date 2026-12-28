import { describe, expect, it } from 'vite-plus/test';
import { parseRow, parseRows } from './csv.ts';

describe('parseRows', () => {
  it('keeps the rows whose first column starts with #, whatever ends their lines', () => {
    expect(parseRows('#A,1\r\ntext,2\n\n  #B , 3 \n;#C,4\r\n#D')).toEqual([['#A', '1'], ['#B', '3'], ['#D']]);
  });

  it('drops what follows //, and a row with nothing before it', () => {
    expect(parseRows('#A,1//,2\n//#B,1\n#C,a/b')).toEqual([
      ['#A', '1'],
      ['#C', 'a/b'],
    ]);
  });

  it('takes a quoted first column', () => {
    expect(parseRows(`"#A",1\n'#B',2\n"A",3\n" #C",4`)).toEqual([
      ['#A', '1'],
      ['#B', '2'],
    ]);
  });
});

describe('parseRow', () => {
  it('splits by tabs when the line has one, else by commas', () => {
    expect(parseRow('#A\t1,2\t 3 ')).toEqual(['#A', '1,2', '3']);
    expect(parseRow('#A,1,,2')).toEqual(['#A', '1', '', '2']);
    expect(parseRow('')).toEqual([]);
  });

  it('takes one quote from each end of a value', () => {
    expect(parseRow(`"a",'b',"c,d",""e"",",'`)).toEqual(['a', 'b', 'c', 'd', '"e"', '', '']);
  });
});
