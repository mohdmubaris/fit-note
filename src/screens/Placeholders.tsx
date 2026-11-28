import { Screen } from '../ui/Screen'
import { Card, Empty } from '../ui/basics'

// Built in a later step of Phase 1.

export function Progress() {
  return (
    <Screen title="Progress">
      <Card glassy hero>
        <Empty emoji="📈" title="Nothing to chart yet" text="Finish a workout and your volume, PRs and streaks show up here." />
      </Card>
    </Screen>
  )
}
