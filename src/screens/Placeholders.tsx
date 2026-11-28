import { nav } from '../state/nav'
import { Screen } from '../ui/Screen'
import { Card, Empty } from '../ui/basics'

// Built in the next steps of Phase 1 (workout logger, then progress).

export function Workout() {
  return (
    <Screen title="Workout">
      <Card glassy hero>
        <Empty
          emoji="🏋️" title="Ready when you are"
          text="The live workout logger is the next thing being built. Pick a plan meanwhile."
          action="Browse plans" onAction={() => nav.go('plans')}
        />
      </Card>
    </Screen>
  )
}

export function Progress() {
  return (
    <Screen title="Progress">
      <Card glassy hero>
        <Empty emoji="📈" title="Nothing to chart yet" text="Finish a workout and your volume, PRs and streaks show up here." />
      </Card>
    </Screen>
  )
}
