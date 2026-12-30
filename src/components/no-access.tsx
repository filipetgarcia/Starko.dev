import { signOut } from "@/app/(auth)/actions"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export function NoAccess({ email }: { email: string }) {
  return (
    <div className="flex min-h-svh items-center justify-center p-4">
      <Card className="w-full max-w-sm border shadow-none ring-0">
        <CardHeader>
          <CardTitle>You&apos;re signed in, but not part of a club yet</CardTitle>
          <CardDescription>
            {email} hasn&apos;t been invited to a workspace. Ask an admin at your club to invite this email, then sign in again.
          </CardDescription>
          <form action={signOut} className="pt-2">
            <Button type="submit" size="sm" variant="outline">
              Sign out
            </Button>
          </form>
        </CardHeader>
      </Card>
    </div>
  )
}
