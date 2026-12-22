export interface Question {
  prompt: string;
  expected: string;
}

export const QUESTIONS: Question[] = [
  { prompt: 'What is 17 multiplied by 23?', expected: '391' },
  { prompt: 'What is 144 divided by 12, plus 7?', expected: '19' },
  { prompt: 'All bloops are razzies. All razzies are lazzies. Are all bloops lazzies? Answer yes or no.', expected: 'yes' },
  { prompt: 'What is the next number in the sequence 2, 6, 18, 54, ?', expected: '162' },
  { prompt: 'A train travels at 60 km/h for 2.5 hours. How many kilometers does it travel?', expected: '150' },
  { prompt: 'Convert 3.5 kilograms to grams.', expected: '3500' },
  { prompt: 'Tom has 5 apples. He gives 2 away and then buys 7 more. How many apples does he have?', expected: '10' },
  { prompt: 'What is the next number in the sequence 1, 1, 2, 3, 5, 8, ?', expected: '13' },
  { prompt: 'Today is Wednesday. What day of the week is it 10 days from today?', expected: 'saturday' },
  { prompt: 'A rectangle is 12 meters long and 5 meters wide. What is its perimeter in meters?', expected: '34' },
];

export interface CodingTask {
  name: string;
  functionName: string;
  prompt: string;
  tests: Array<{ args: unknown[]; expected: unknown }>;
}

export const CODING_TASKS: CodingTask[] = [
  {
    name: 'Reverse words',
    functionName: 'reverseWords',
    prompt: 'Return the words of the string in reverse order, joined by single spaces. Example: "hello big world" gives "world big hello".',
    tests: [
      { args: ['hello big world'], expected: 'world big hello' },
      { args: ['one'], expected: 'one' },
      { args: ['a b'], expected: 'b a' },
    ],
  },
  {
    name: 'Is palindrome',
    functionName: 'isPalindrome',
    prompt: 'Return true if the string reads the same forwards and backwards. Ignore case and ignore all characters that are not letters or digits.',
    tests: [
      { args: ['A man, a plan, a canal: Panama'], expected: true },
      { args: ['hello'], expected: false },
      { args: [''], expected: true },
    ],
  },
  {
    name: 'FizzBuzz array',
    functionName: 'fizzBuzz',
    prompt: 'Return an array of strings for the numbers 1 to n. Use "Fizz" for multiples of 3, "Buzz" for multiples of 5, "FizzBuzz" for both, and the number as a string otherwise.',
    tests: [
      { args: [5], expected: ['1', '2', 'Fizz', '4', 'Buzz'] },
      { args: [15], expected: ['1', '2', 'Fizz', '4', 'Buzz', 'Fizz', '7', '8', 'Fizz', 'Buzz', '11', 'Fizz', '13', '14', 'FizzBuzz'] },
      { args: [0], expected: [] },
    ],
  },
  {
    name: 'Flatten array',
    functionName: 'flatten',
    prompt: 'Flatten an array with any depth of nesting into one flat array. Do not change the order.',
    tests: [
      { args: [[1, [2, [3, [4]]]]], expected: [1, 2, 3, 4] },
      { args: [[]], expected: [] },
      { args: [[[1], [2, [3]], 4]], expected: [1, 2, 3, 4] },
    ],
  },
  {
    name: 'Roman numerals',
    functionName: 'toRoman',
    prompt: 'Convert an integer from 1 to 3999 to a Roman numeral string.',
    tests: [
      { args: [4], expected: 'IV' },
      { args: [1994], expected: 'MCMXCIV' },
      { args: [3999], expected: 'MMMCMXCIX' },
    ],
  },
  {
    name: 'Two sum',
    functionName: 'twoSum',
    prompt: 'Given an array of numbers and a target, return the indices [i, j] with i < j of the two numbers that add up to the target. Exactly one solution exists.',
    tests: [
      { args: [[2, 7, 11, 15], 9], expected: [0, 1] },
      { args: [[3, 2, 4], 6], expected: [1, 2] },
      { args: [[3, 3], 6], expected: [0, 1] },
    ],
  },
];

export const INTELLIGENCE_INSTRUCTION =
  'Solve the problem. Keep the reasoning short. End your reply with one final line in this exact form: ANSWER: <answer>. The answer must be only a number or a single word.';

export function codingPrompt(task: CodingTask): string {
  return `Write a JavaScript function named ${task.functionName}. ${task.prompt} Reply with one fenced javascript code block that holds only the function. No explanation, no example calls.`;
}

export const SPEED_WARMUP_PROMPT = 'Say hello.';
export const SPEED_PROMPT = 'Write a detailed essay about how the internet changed communication, education and business over the last thirty years.';
