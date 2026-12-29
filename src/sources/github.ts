import type { Cell } from "./types";

/**
 * get the contribution grid from a GitHub user's GraphQL contributionsCollection
 * (the trailing year by default, as seen on the GitHub profile page)
 *
 * @param userName github user name
 * @param options githubToken and optional GitHub API base url
 */
export const getGithubUserContribution = async (
  userName: string,
  o: { githubToken: string; baseUrl?: string },
): Promise<Cell[]> => {
  const query = /* GraphQL */ `
    query ($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            weeks {
              contributionDays {
                contributionCount
                contributionLevel
                weekday
                date
              }
            }
          }
        }
      }
    }
  `;
  const variables = { login: userName };

  const apiUrl = o.baseUrl
    ? `${o.baseUrl}/api/graphql`
    : "https://api.github.com/graphql";

  const res = await fetch(apiUrl, {
    headers: {
      Authorization: `bearer ${o.githubToken}`,
      "Content-Type": "application/json",
      "User-Agent": "h1s97x",
    },
    method: "POST",
    body: JSON.stringify({ variables, query }),
  });

  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));

  const { data, errors } = (await res.json()) as {
    data?: GraphQLRes | null;
    errors?: { message?: string }[];
  };

  if (errors?.[0])
    throw new Error(
      errors[0].message || `GitHub GraphQL error for "${userName}"`,
    );

  const user = data?.user;
  if (!user) throw new Error(`GitHub user "${userName}" not found`);

  const weeks = user.contributionsCollection?.contributionCalendar?.weeks;
  if (!Array.isArray(weeks))
    throw new Error(
      `Unexpected GitHub contributions response for "${userName}"`,
    );

  return weeks.flatMap(({ contributionDays }, x) =>
    contributionDays.map((d) => ({
      x,
      y: d.weekday,
      date: d.date,
      count: d.contributionCount,
      level:
        (d.contributionLevel === "FOURTH_QUARTILE" && 4) ||
        (d.contributionLevel === "THIRD_QUARTILE" && 3) ||
        (d.contributionLevel === "SECOND_QUARTILE" && 2) ||
        (d.contributionLevel === "FIRST_QUARTILE" && 1) ||
        0,
    })),
  );
};

type GraphQLRes = {
  user?: {
    contributionsCollection?: {
      contributionCalendar?: {
        weeks?: {
          contributionDays: {
            contributionCount: number;
            contributionLevel:
              | "FOURTH_QUARTILE"
              | "THIRD_QUARTILE"
              | "SECOND_QUARTILE"
              | "FIRST_QUARTILE"
              | "NONE";
            date: string;
            weekday: number;
          }[];
        }[];
      };
    };
  } | null;
};
