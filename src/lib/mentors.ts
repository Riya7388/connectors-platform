interface Result { data: any; error: { code?: string } | null }

/**
 * Runs a query on mentors_public that uses is_archived. A database that has not had the migrations yet
 * lacks that column and refuses the whole query; it has no hidden mentors either, so ask again without it.
 */
export async function queryMentors(query: (hasArchived: boolean) => PromiseLike<Result>): Promise<Result> {
  const result = await query(true);
  return result.error?.code === "42703" ? query(false) : result;
}
