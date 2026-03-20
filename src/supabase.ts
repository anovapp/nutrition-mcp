import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let supabase: SupabaseClient;

export function getSupabase(): SupabaseClient {
    if (!supabase) {
        const url = process.env.SUPABASE_URL;
        const key = process.env.SUPABASE_SECRET_KEY;
        if (!url || !key) {
            throw new Error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY");
        }
        supabase = createClient(url, key);
    }
    return supabase;
}

// ---------- Auth ----------

export async function signUpUser(
    email: string,
    password: string,
): Promise<string> {
    const { data, error } = await getSupabase().auth.signUp({
        email,
        password,
    });

    if (error) throw new Error(error.message);
    if (!data.user) throw new Error("Sign-up failed");
    return data.user.id;
}

export async function signInUser(
    email: string,
    password: string,
): Promise<string> {
    const { data, error } = await getSupabase().auth.signInWithPassword({
        email,
        password,
    });

    if (error) throw new Error(error.message);
    return data.user.id;
}

// ---------- Meals ----------

export interface Meal {
    id: string;
    user_id: string;
    logged_at: string;
    meal_type: string | null;
    description: string;
    calories: number | null;
    protein_g: number | null;
    carbs_g: number | null;
    fat_g: number | null;
    notes: string | null;
}

export interface MealInput {
    description: string;
    meal_type: "breakfast" | "lunch" | "dinner" | "snack";
    calories?: number;
    protein_g?: number;
    carbs_g?: number;
    fat_g?: number;
    logged_at?: string;
    notes?: string;
}

export async function insertMeal(
    userId: string,
    input: MealInput,
): Promise<Meal> {
    const { data, error } = await getSupabase()
        .from("meals")
        .insert({
            user_id: userId,
            description: input.description,
            meal_type: input.meal_type,
            calories: input.calories ?? null,
            protein_g: input.protein_g ?? null,
            carbs_g: input.carbs_g ?? null,
            fat_g: input.fat_g ?? null,
            logged_at: input.logged_at ?? new Date().toISOString(),
            notes: input.notes ?? null,
        })
        .select()
        .single();

    if (error) throw new Error(`Failed to insert meal: ${error.message}`);
    return data as Meal;
}

export async function getMealsByDate(
    userId: string,
    date: string,
): Promise<Meal[]> {
    const startOfDay = `${date}T00:00:00`;
    const endOfDay = `${date}T23:59:59`;

    const { data, error } = await getSupabase()
        .from("meals")
        .select("*")
        .eq("user_id", userId)
        .gte("logged_at", startOfDay)
        .lte("logged_at", endOfDay)
        .order("logged_at", { ascending: true });

    if (error) throw new Error(`Failed to get meals: ${error.message}`);
    return (data as Meal[]) ?? [];
}

export async function getMealsInRange(
    userId: string,
    startDate: string,
    endDate: string,
): Promise<Meal[]> {
    const { data, error } = await getSupabase()
        .from("meals")
        .select("*")
        .eq("user_id", userId)
        .gte("logged_at", `${startDate}T00:00:00`)
        .lte("logged_at", `${endDate}T23:59:59`)
        .order("logged_at", { ascending: true });

    if (error) throw new Error(`Failed to get meals: ${error.message}`);
    return (data as Meal[]) ?? [];
}

export async function deleteMeal(userId: string, id: string): Promise<void> {
    const { error } = await getSupabase()
        .from("meals")
        .delete()
        .eq("id", id)
        .eq("user_id", userId);

    if (error) throw new Error(`Failed to delete meal: ${error.message}`);
}

export async function updateMeal(
    userId: string,
    id: string,
    fields: Partial<MealInput>,
): Promise<Meal> {
    const update: Record<string, unknown> = {};
    if (fields.description !== undefined)
        update.description = fields.description;
    if (fields.meal_type !== undefined) update.meal_type = fields.meal_type;
    if (fields.calories !== undefined) update.calories = fields.calories;
    if (fields.protein_g !== undefined) update.protein_g = fields.protein_g;
    if (fields.carbs_g !== undefined) update.carbs_g = fields.carbs_g;
    if (fields.fat_g !== undefined) update.fat_g = fields.fat_g;
    if (fields.logged_at !== undefined) update.logged_at = fields.logged_at;
    if (fields.notes !== undefined) update.notes = fields.notes;

    const { data, error } = await getSupabase()
        .from("meals")
        .update(update)
        .eq("id", id)
        .eq("user_id", userId)
        .select()
        .single();

    if (error) throw new Error(`Failed to update meal: ${error.message}`);
    return data as Meal;
}

// ---------- Recipes ----------

export interface RecipeIngredient {
    id: string;
    recipe_id: string;
    name: string;
    quantity: string | null;
    unit: string | null;
    order_index: number;
}

export interface RecipeStep {
    id: string;
    recipe_id: string;
    step_number: number;
    instruction: string;
}

export interface Recipe {
    id: string;
    user_id: string;
    name: string;
    description: string | null;
    servings: number | null;
    calories_per_serving: number | null;
    protein_g: number | null;
    carbs_g: number | null;
    fat_g: number | null;
    tags: string[] | null;
    created_at: string;
    updated_at: string;
    ingredients: RecipeIngredient[];
    steps: RecipeStep[];
}

export interface RecipeIngredientInput {
    name: string;
    quantity?: string;
    unit?: string;
}

export interface RecipeStepInput {
    instruction: string;
}

export interface RecipeInput {
    name: string;
    description?: string;
    servings?: number;
    calories_per_serving?: number;
    protein_g?: number;
    carbs_g?: number;
    fat_g?: number;
    tags?: string[];
    ingredients?: RecipeIngredientInput[];
    steps?: RecipeStepInput[];
}

async function getRecipeWithDetails(recipeId: string): Promise<Recipe> {
    const sb = getSupabase();
    const [recipeResult, ingResult, stepsResult] = await Promise.all([
        sb.from("recipes").select("*").eq("id", recipeId).single(),
        sb.from("recipe_ingredients")
            .select("*")
            .eq("recipe_id", recipeId)
            .order("order_index"),
        sb.from("recipe_steps")
            .select("*")
            .eq("recipe_id", recipeId)
            .order("step_number"),
    ]);
    if (recipeResult.error)
        throw new Error(
            `Failed to fetch recipe: ${recipeResult.error.message}`,
        );
    return {
        ...recipeResult.data,
        ingredients: ingResult.data ?? [],
        steps: stepsResult.data ?? [],
    } as Recipe;
}

export async function insertRecipe(
    userId: string,
    input: RecipeInput,
): Promise<Recipe> {
    const sb = getSupabase();
    const { data, error } = await sb
        .from("recipes")
        .insert({
            user_id: userId,
            name: input.name,
            description: input.description ?? null,
            servings: input.servings ?? null,
            calories_per_serving: input.calories_per_serving ?? null,
            protein_g: input.protein_g ?? null,
            carbs_g: input.carbs_g ?? null,
            fat_g: input.fat_g ?? null,
            tags: input.tags ?? null,
        })
        .select()
        .single();
    if (error) throw new Error(`Failed to insert recipe: ${error.message}`);

    const recipeId = data.id;

    if (input.ingredients && input.ingredients.length > 0) {
        const { error: ingErr } = await sb.from("recipe_ingredients").insert(
            input.ingredients.map((ing, i) => ({
                recipe_id: recipeId,
                name: ing.name,
                quantity: ing.quantity ?? null,
                unit: ing.unit ?? null,
                order_index: i,
            })),
        );
        if (ingErr)
            throw new Error(`Failed to insert ingredients: ${ingErr.message}`);
    }

    if (input.steps && input.steps.length > 0) {
        const { error: stepErr } = await sb.from("recipe_steps").insert(
            input.steps.map((step, i) => ({
                recipe_id: recipeId,
                step_number: i + 1,
                instruction: step.instruction,
            })),
        );
        if (stepErr)
            throw new Error(`Failed to insert steps: ${stepErr.message}`);
    }

    return getRecipeWithDetails(recipeId);
}

export async function getRecipes(
    userId: string,
    filters?: { tag?: string; name?: string },
): Promise<Recipe[]> {
    const sb = getSupabase();
    let query = sb.from("recipes").select("*").eq("user_id", userId);
    if (filters?.tag) query = query.contains("tags", [filters.tag]);
    if (filters?.name) query = query.ilike("name", `%${filters.name}%`);
    query = query.order("created_at", { ascending: false });

    const { data, error } = await query;
    if (error) throw new Error(`Failed to get recipes: ${error.message}`);

    return Promise.all(
        (data as Recipe[]).map(async (r) => {
            const [ingResult, stepsResult] = await Promise.all([
                sb.from("recipe_ingredients")
                    .select("*")
                    .eq("recipe_id", r.id)
                    .order("order_index"),
                sb.from("recipe_steps")
                    .select("*")
                    .eq("recipe_id", r.id)
                    .order("step_number"),
            ]);
            return {
                ...r,
                ingredients: ingResult.data ?? [],
                steps: stepsResult.data ?? [],
            };
        }),
    );
}

export async function getRecipeById(
    userId: string,
    id: string,
): Promise<Recipe | null> {
    const sb = getSupabase();
    const { data, error } = await sb
        .from("recipes")
        .select("*")
        .eq("id", id)
        .eq("user_id", userId)
        .single();
    if (error || !data) return null;

    const [ingResult, stepsResult] = await Promise.all([
        sb.from("recipe_ingredients")
            .select("*")
            .eq("recipe_id", id)
            .order("order_index"),
        sb.from("recipe_steps")
            .select("*")
            .eq("recipe_id", id)
            .order("step_number"),
    ]);
    return {
        ...data,
        ingredients: ingResult.data ?? [],
        steps: stepsResult.data ?? [],
    } as Recipe;
}

export async function updateRecipe(
    userId: string,
    id: string,
    fields: Partial<RecipeInput>,
): Promise<Recipe> {
    const sb = getSupabase();
    const update: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
    };
    if (fields.name !== undefined) update.name = fields.name;
    if (fields.description !== undefined)
        update.description = fields.description;
    if (fields.servings !== undefined) update.servings = fields.servings;
    if (fields.calories_per_serving !== undefined)
        update.calories_per_serving = fields.calories_per_serving;
    if (fields.protein_g !== undefined) update.protein_g = fields.protein_g;
    if (fields.carbs_g !== undefined) update.carbs_g = fields.carbs_g;
    if (fields.fat_g !== undefined) update.fat_g = fields.fat_g;
    if (fields.tags !== undefined) update.tags = fields.tags;

    const { error } = await sb
        .from("recipes")
        .update(update)
        .eq("id", id)
        .eq("user_id", userId);
    if (error) throw new Error(`Failed to update recipe: ${error.message}`);

    if (fields.ingredients !== undefined) {
        await sb.from("recipe_ingredients").delete().eq("recipe_id", id);
        if (fields.ingredients.length > 0) {
            const { error: ingErr } = await sb
                .from("recipe_ingredients")
                .insert(
                    fields.ingredients.map((ing, i) => ({
                        recipe_id: id,
                        name: ing.name,
                        quantity: ing.quantity ?? null,
                        unit: ing.unit ?? null,
                        order_index: i,
                    })),
                );
            if (ingErr)
                throw new Error(
                    `Failed to update ingredients: ${ingErr.message}`,
                );
        }
    }

    if (fields.steps !== undefined) {
        await sb.from("recipe_steps").delete().eq("recipe_id", id);
        if (fields.steps.length > 0) {
            const { error: stepErr } = await sb.from("recipe_steps").insert(
                fields.steps.map((step, i) => ({
                    recipe_id: id,
                    step_number: i + 1,
                    instruction: step.instruction,
                })),
            );
            if (stepErr)
                throw new Error(`Failed to update steps: ${stepErr.message}`);
        }
    }

    return getRecipeWithDetails(id);
}

export async function deleteRecipe(userId: string, id: string): Promise<void> {
    const { error } = await getSupabase()
        .from("recipes")
        .delete()
        .eq("id", id)
        .eq("user_id", userId);
    if (error) throw new Error(`Failed to delete recipe: ${error.message}`);
}

// ---------- Meal Plan ----------

export interface MealPlan {
    id: string;
    user_id: string;
    planned_date: string;
    meal_type: string;
    recipe_id: string | null;
    name: string;
    calories: number | null;
    protein_g: number | null;
    carbs_g: number | null;
    fat_g: number | null;
    notes: string | null;
    created_at: string;
}

export interface MealPlanInput {
    planned_date: string;
    meal_type: "breakfast" | "lunch" | "dinner" | "snack";
    recipe_id?: string;
    name: string;
    calories?: number;
    protein_g?: number;
    carbs_g?: number;
    fat_g?: number;
    notes?: string;
}

export async function insertMealPlan(
    userId: string,
    input: MealPlanInput,
): Promise<MealPlan> {
    const { data, error } = await getSupabase()
        .from("meal_plan")
        .insert({
            user_id: userId,
            planned_date: input.planned_date,
            meal_type: input.meal_type,
            recipe_id: input.recipe_id ?? null,
            name: input.name,
            calories: input.calories ?? null,
            protein_g: input.protein_g ?? null,
            carbs_g: input.carbs_g ?? null,
            fat_g: input.fat_g ?? null,
            notes: input.notes ?? null,
        })
        .select()
        .single();
    if (error)
        throw new Error(`Failed to insert meal plan: ${error.message}`);
    return data as MealPlan;
}

export async function getMealPlanByDate(
    userId: string,
    date: string,
): Promise<MealPlan[]> {
    const { data, error } = await getSupabase()
        .from("meal_plan")
        .select("*")
        .eq("user_id", userId)
        .eq("planned_date", date)
        .order("meal_type");
    if (error) throw new Error(`Failed to get meal plan: ${error.message}`);
    return (data as MealPlan[]) ?? [];
}

export async function getMealPlanByDateRange(
    userId: string,
    startDate: string,
    endDate: string,
): Promise<MealPlan[]> {
    const { data, error } = await getSupabase()
        .from("meal_plan")
        .select("*")
        .eq("user_id", userId)
        .gte("planned_date", startDate)
        .lte("planned_date", endDate)
        .order("planned_date")
        .order("meal_type");
    if (error) throw new Error(`Failed to get meal plan: ${error.message}`);
    return (data as MealPlan[]) ?? [];
}

export async function getMealPlanById(
    userId: string,
    id: string,
): Promise<MealPlan | null> {
    const { data, error } = await getSupabase()
        .from("meal_plan")
        .select("*")
        .eq("id", id)
        .eq("user_id", userId)
        .single();
    if (error || !data) return null;
    return data as MealPlan;
}

export async function deleteMealPlan(
    userId: string,
    id: string,
): Promise<void> {
    const { error } = await getSupabase()
        .from("meal_plan")
        .delete()
        .eq("id", id)
        .eq("user_id", userId);
    if (error)
        throw new Error(`Failed to delete meal plan entry: ${error.message}`);
}

// ---------- Delete all user data ----------

export async function deleteAllUserData(userId: string): Promise<void> {
    const sb = getSupabase();

    const { error: analyticsErr } = await sb
        .from("tool_analytics")
        .delete()
        .eq("user_id", userId);
    if (analyticsErr)
        throw new Error(`Failed to delete analytics: ${analyticsErr.message}`);

    const { error: mealPlanErr } = await sb
        .from("meal_plan")
        .delete()
        .eq("user_id", userId);
    if (mealPlanErr)
        throw new Error(
            `Failed to delete meal plan: ${mealPlanErr.message}`,
        );

    const { error: recipesErr } = await sb
        .from("recipes")
        .delete()
        .eq("user_id", userId);
    if (recipesErr)
        throw new Error(`Failed to delete recipes: ${recipesErr.message}`);

    const { error: mealsErr } = await sb
        .from("meals")
        .delete()
        .eq("user_id", userId);
    if (mealsErr)
        throw new Error(`Failed to delete meals: ${mealsErr.message}`);

    const { error: tokensErr } = await sb
        .from("oauth_tokens")
        .delete()
        .eq("user_id", userId);
    if (tokensErr)
        throw new Error(`Failed to delete tokens: ${tokensErr.message}`);

    const { error: refreshErr } = await sb
        .from("refresh_tokens")
        .delete()
        .eq("user_id", userId);
    if (refreshErr)
        throw new Error(
            `Failed to delete refresh tokens: ${refreshErr.message}`,
        );

    const { error: authErr } = await sb
        .from("auth_codes")
        .delete()
        .eq("user_id", userId);
    if (authErr)
        throw new Error(`Failed to delete auth codes: ${authErr.message}`);

    const { error: userErr } = await sb.auth.admin.deleteUser(userId);
    if (userErr) throw new Error(`Failed to delete user: ${userErr.message}`);
}

// ---------- OAuth tokens ----------

export async function storeToken(token: string, userId: string): Promise<void> {
    const expiresAt = new Date(
        Date.now() + 365 * 24 * 60 * 60 * 1000,
    ).toISOString();

    const { error } = await getSupabase().from("oauth_tokens").upsert(
        {
            token,
            user_id: userId,
            expires_at: expiresAt,
        },
        { onConflict: "token" },
    );

    if (error) throw new Error(`Failed to store token: ${error.message}`);
}

export async function getUserIdByToken(token: string): Promise<string | null> {
    const { data, error } = await getSupabase()
        .from("oauth_tokens")
        .select("user_id")
        .eq("token", token)
        .gt("expires_at", new Date().toISOString())
        .single();

    if (error || !data) return null;
    return data.user_id as string;
}

// ---------- Auth codes ----------

export async function storeAuthCode(
    code: string,
    redirectUri: string,
    userId: string,
    codeChallenge?: string,
): Promise<void> {
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    const { error } = await getSupabase()
        .from("auth_codes")
        .insert({
            code,
            redirect_uri: redirectUri,
            user_id: userId,
            code_challenge: codeChallenge ?? null,
            expires_at: expiresAt,
        });

    if (error) throw new Error(`Failed to store auth code: ${error.message}`);
}

export interface AuthCodeData {
    code: string;
    redirect_uri: string;
    user_id: string;
    code_challenge: string | null;
}

export async function consumeAuthCode(
    code: string,
): Promise<AuthCodeData | null> {
    const now = new Date().toISOString();

    const { data, error } = await getSupabase()
        .from("auth_codes")
        .delete()
        .eq("code", code)
        .gt("expires_at", now)
        .select()
        .single();

    if (error || !data) return null;
    return data as AuthCodeData;
}

// ---------- Refresh tokens ----------

export async function storeRefreshToken(
    token: string,
    userId: string,
): Promise<void> {
    const expiresAt = new Date(
        Date.now() + 365 * 24 * 60 * 60 * 1000,
    ).toISOString();

    const { error } = await getSupabase().from("refresh_tokens").insert({
        token,
        user_id: userId,
        expires_at: expiresAt,
    });

    if (error)
        throw new Error(`Failed to store refresh token: ${error.message}`);
}

export async function consumeRefreshToken(
    token: string,
): Promise<string | null> {
    const { data, error } = await getSupabase()
        .from("refresh_tokens")
        .delete()
        .eq("token", token)
        .gt("expires_at", new Date().toISOString())
        .select("user_id")
        .single();

    if (error || !data) return null;
    return data.user_id as string;
}

// ---------- Registered clients ----------

export function registerClient(
    clientName: string | null,
    redirectUris: string[],
): void {
    getSupabase()
        .from("registered_clients")
        .insert({
            client_name: clientName,
            redirect_uris: redirectUris,
        })
        .then(({ error }) => {
            if (error) {
                console.warn(
                    "Failed to persist client registration:",
                    error.message,
                );
            }
        });
}
