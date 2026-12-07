import type { FitGoal, FoodItem, Meal } from '../../logic/nutrition'

export interface DietTemplate {
  key: string
  name: string
  emoji: string
  desc: string
  style: 'vegan' | 'veg' | 'egg' | 'meat'
  /** Goals this plan suits best, most suitable first. */
  goals: FitGoal[]
  meals: Meal[]
}

// name | amount | unit | kcal | protein | carbs | fat   (typical values, rounded — real foods vary)
const items = (rows: string): FoodItem[] => rows.trim().split('\n').map((r) => {
  const [name, qty, unit, kcal, protein, carbs, fat] = r.split('|').map((x) => x.trim())
  return { name, qty: Number(qty), unit, kcal: Number(kcal), protein: Number(protein), carbs: Number(carbs), fat: Number(fat) }
})
const meal = (name: string, rows: string): Meal => ({ name, items: items(rows) })

export const DIET_TEMPLATES: DietTemplate[] = [
  {
    key: 'balanced', name: 'Balanced plate', emoji: '🍽️', style: 'meat', goals: ['fit', 'strength', 'muscle', 'lose'],
    desc: 'A bit of everything. Easy to stick to.',
    meals: [
      meal('Breakfast', `Oats|60|g|230|8|40|4\nMilk|250|ml|150|8|12|8\nBanana|1|piece|105|1|27|0\nBoiled eggs|2|piece|140|12|1|10`),
      meal('Lunch', `Cooked rice|200|g|260|5|57|1\nGrilled chicken|150|g|250|46|0|5\nMixed vegetables|150|g|70|3|12|1\nOlive oil|10|ml|90|0|0|10`),
      meal('Snack', `Greek yoghurt|150|g|130|15|6|5\nMixed nuts|25|g|150|5|5|13\nApple|1|piece|95|0|25|0`),
      meal('Dinner', `Wholewheat bread|2|slice|160|8|28|2\nBaked fish|150|g|200|36|0|6\nSalad with dressing|150|g|90|2|8|6`),
    ],
  },
  {
    key: 'protein', name: 'High protein', emoji: '🍗', style: 'meat', goals: ['muscle', 'strength', 'lose'],
    desc: 'Extra protein to build and keep muscle.',
    meals: [
      meal('Breakfast', `Eggs (scrambled)|3|piece|220|19|2|15\nWholewheat toast|2|slice|160|8|28|2\nGreek yoghurt|150|g|130|15|6|5`),
      meal('Lunch', `Grilled chicken|200|g|330|62|0|7\nCooked rice|150|g|195|4|43|0\nBroccoli|150|g|50|4|10|1\nOlive oil|10|ml|90|0|0|10`),
      meal('Snack', `Whey or milk shake|1|glass|180|25|10|4\nBanana|1|piece|105|1|27|0\nPeanut butter|15|g|90|4|3|8`),
      meal('Dinner', `Lean beef or fish|180|g|300|42|0|14\nSweet potato|200|g|170|3|40|0\nGreen salad|150|g|40|2|7|0`),
    ],
  },
  {
    key: 'lowcarb', name: 'Lower carb', emoji: '🥑', style: 'meat', goals: ['lose', 'fit'],
    desc: 'Fewer starches, more protein and vegetables.',
    meals: [
      meal('Breakfast', `Omelette (3 eggs)|3|piece|250|19|2|18\nAvocado|100|g|160|2|9|15\nTomato|100|g|20|1|4|0`),
      meal('Lunch', `Grilled chicken|180|g|300|55|0|6\nMixed salad|250|g|70|4|12|1\nOlive oil|15|ml|135|0|0|15\nFeta or paneer|40|g|110|6|1|9`),
      meal('Snack', `Almonds|30|g|175|6|6|15\nGreek yoghurt|150|g|130|15|6|5`),
      meal('Dinner', `Baked fish|200|g|270|48|0|8\nRoasted vegetables|250|g|130|5|22|3\nCooked rice|80|g|105|2|23|0`),
    ],
  },
  {
    key: 'veg', name: 'Vegetarian', emoji: '🥗', style: 'veg', goals: ['fit', 'muscle', 'lose', 'strength'],
    desc: 'No meat or fish. Dairy for protein.',
    meals: [
      meal('Breakfast', `Oats|60|g|230|8|40|4\nMilk|250|ml|150|8|12|8\nPeanut butter|20|g|120|5|4|10\nBanana|1|piece|105|1|27|0`),
      meal('Lunch', `Cooked rice|180|g|235|4|51|0\nLentils (cooked)|200|g|230|18|40|1\nPaneer or tofu|100|g|260|18|4|20\nVegetables|150|g|70|3|12|1`),
      meal('Snack', `Greek yoghurt|200|g|170|20|8|6\nMixed nuts|25|g|150|5|5|13`),
      meal('Dinner', `Wholewheat chapati|2|piece|200|6|36|4\nChickpea curry|200|g|270|13|36|8\nSalad|150|g|40|2|7|0`),
    ],
  },
  {
    key: 'vegan', name: 'Plant-based', emoji: '🌱', style: 'vegan', goals: ['fit', 'lose', 'muscle', 'strength'],
    desc: 'Nothing from animals. Beans, tofu, grains.',
    meals: [
      meal('Breakfast', `Oats|70|g|270|9|47|5\nSoy milk|250|ml|110|8|8|5\nChia seeds|15|g|75|3|6|5\nBerries|100|g|55|1|13|0`),
      meal('Lunch', `Cooked quinoa or rice|200|g|240|8|42|4\nTofu|150|g|180|20|4|10\nBlack beans|120|g|160|10|28|1\nVegetables|150|g|70|3|12|1`),
      meal('Snack', `Hummus|60|g|100|5|9|6\nWholewheat pita|1|piece|170|6|35|1\nCarrot sticks|100|g|40|1|10|0`),
      meal('Dinner', `Lentil dal|250|g|290|22|50|1\nCooked rice|120|g|155|3|34|0\nSpinach with oil|150|g|90|4|6|6`),
    ],
  },
  {
    key: 'indian-veg', name: 'Indian vegetarian', emoji: '🍛', style: 'veg', goals: ['fit', 'muscle', 'lose', 'strength'],
    desc: 'Home-style meals: dal, roti, curd, paneer.',
    meals: [
      meal('Breakfast', `Idli|3|piece|175|6|36|1\nSambar|200|g|130|7|20|3\nMilk tea or coffee|1|cup|80|3|9|3`),
      meal('Lunch', `Chapati|2|piece|200|6|36|4\nDal|200|g|230|14|34|4\nPaneer curry|120|g|280|16|8|20\nCurd|100|g|60|4|5|3\nVegetable sabzi|150|g|110|3|14|5`),
      meal('Snack', `Roasted chana|40|g|150|8|24|3\nButtermilk|250|ml|60|4|6|2\nFruit|1|piece|95|0|25|0`),
      meal('Dinner', `Cooked rice|150|g|195|4|43|0\nRajma or chole|200|g|260|14|38|6\nSalad|150|g|40|2|7|0`),
    ],
  },
  {
    key: 'indian-nonveg', name: 'Indian non-veg', emoji: '🍲', style: 'meat', goals: ['muscle', 'strength', 'fit', 'lose'],
    desc: 'Egg, chicken and fish with rice and roti.',
    meals: [
      meal('Breakfast', `Egg bhurji (3 eggs)|3|piece|260|19|4|19\nChapati|2|piece|200|6|36|4\nMilk tea or coffee|1|cup|80|3|9|3`),
      meal('Lunch', `Cooked rice|200|g|260|5|57|1\nChicken curry|200|g|320|38|6|16\nDal|150|g|170|10|26|3\nSalad|100|g|25|1|5|0`),
      meal('Snack', `Boiled eggs|2|piece|140|12|1|10\nBanana|1|piece|105|1|27|0`),
      meal('Dinner', `Chapati|2|piece|200|6|36|4\nFish curry|180|g|260|34|5|11\nVegetable sabzi|150|g|110|3|14|5\nCurd|100|g|60|4|5|3`),
    ],
  },
  {
    key: 'egg', name: 'Eggetarian', emoji: '🥚', style: 'egg', goals: ['muscle', 'fit', 'lose', 'strength'],
    desc: 'Vegetarian plus eggs for easy protein.',
    meals: [
      meal('Breakfast', `Omelette (3 eggs)|3|piece|250|19|2|18\nWholewheat toast|2|slice|160|8|28|2\nMilk|200|ml|120|6|10|6`),
      meal('Lunch', `Cooked rice|180|g|235|4|51|0\nDal or lentils|200|g|230|16|36|3\nEgg curry (2 eggs)|2|piece|220|13|6|16\nVegetables|150|g|70|3|12|1`),
      meal('Snack', `Greek yoghurt or curd|200|g|150|14|9|6\nMixed nuts|25|g|150|5|5|13`),
      meal('Dinner', `Chapati|2|piece|200|6|36|4\nPaneer or tofu|100|g|260|18|4|20\nSalad|150|g|40|2|7|0`),
    ],
  },
]
