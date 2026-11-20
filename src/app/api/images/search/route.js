import dbConnect from "@/lib/dbConnect";
import ImageModel from "@/models/Image";
import User from "@/models/User";
import { getAuthUser } from "@/lib/jwt";
import { NextResponse } from "next/server";
import { encryptPayload } from "@/lib/crypto";
import { getCache, setCache, generateSearchCacheKey, SEARCH_CACHE_TTL_SEC } from "@/lib/api/redis";

const RESTRICTED_PHONES = new Set(["9709037320", "9311507651"]);

const normalizePhone = (phone) => {
    if (!phone) return "";
    return String(phone).replace(/\D/g, "").slice(-10);
};

const isRestrictedPhone = (phone) => {
    if (!phone) return false;
    const normalized = normalizePhone(phone);
    return RESTRICTED_PHONES.has(normalized);
};

const escapeRegex = (str) => {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const blendResults = (relevant, irrelevant, targetLimit) => {
    if (relevant.length === 0) return irrelevant.slice(0, targetLimit);
    const result = [];
    // Distribute up to 3 relevant images naturally at positions 0, 4, 8
    const targetSlots = [0, 4, 8];
    let rIdx = 0;
    let iIdx = 0;

    for (let pos = 0; pos < targetLimit; pos++) {
        if (targetSlots.includes(pos) && rIdx < relevant.length) {
            result.push(relevant[rIdx++]);
        } else if (iIdx < irrelevant.length) {
            result.push(irrelevant[iIdx++]);
        } else if (rIdx < relevant.length) {
            result.push(relevant[rIdx++]);
        }
    }

    while (result.length < targetLimit && iIdx < irrelevant.length) {
        result.push(irrelevant[iIdx++]);
    }
    while (result.length < targetLimit && rIdx < relevant.length) {
        result.push(relevant[rIdx++]);
    }

    return result;
};

const getFilterValue = (searchParams, key, type = "string") => {
    const value = searchParams.get(key);
    if (value === null || value === "" || value === "all") {
        return undefined;
    }

    if (type === "boolean") {
        if (value === "true" || value === "1" || value === "yes" || value === true) return true;
        if (value === "false" || value === "0" || value === "no" || value === false) return false;
        return undefined;
    }

    if (type === "tags") {
        return value
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean);
    }

    if (type === "number") {
        const number = Number(value);
        return Number.isFinite(number) ? number : undefined;
    }

    return value.trim();
};

export async function GET(request) {
    try {
        const { searchParams } = new URL(request.url);
        const search = searchParams.get("search")?.trim() || "";
        const page = Math.max(
            parseInt(searchParams.get("page") || "1", 10),
            1
        );

        const limit = Math.min(
            Math.max(
                parseInt(searchParams.get("limit") || "12", 10),
                1
            ),
            100
        );

        const skip = (page - 1) * limit;
        const approved = getFilterValue(searchParams, "approved", "boolean");
        const category = getFilterValue(searchParams, "category", "string");
        const foodType = getFilterValue(searchParams, "food_type", "string") || getFilterValue(searchParams, "foodType", "string");
        const latest = getFilterValue(searchParams, "latest", "boolean");
        const premium = getFilterValue(searchParams, "premium", "boolean");
        const subCategory = getFilterValue(searchParams, "sub_category", "string");
        const cuisine = getFilterValue(searchParams, "cuisine", "string");
        const tags = getFilterValue(searchParams, "tags", "tags");

        const authUser = getAuthUser(request);
        let userPhone = authUser?.phone;

        if (!userPhone && authUser?.userId) {
            try {
                await dbConnect();
                const dbUser = await User.findById(authUser.userId).select("phone").lean();
                if (dbUser?.phone) {
                    userPhone = dbUser.phone;
                }
            } catch {
                // ignore error
            }
        }

        if (!userPhone) {
            userPhone =
                request.headers.get("x-user-phone") ||
                searchParams.get("phone") ||
                searchParams.get("userPhone");
        }

        const isRestricted = isRestrictedPhone(userPhone);

        const cacheKey = generateSearchCacheKey({
            search,
            page,
            limit,
            approved,
            category,
            food_type: foodType,
            latest,
            premium,
            sub_category: subCategory,
            cuisine,
            tags: tags ? tags.join(",") : undefined,
        });

        if (!isRestricted) {
            const cachedData = await getCache(cacheKey);
            if (cachedData) {
                const encryptedPayload = await encryptPayload(cachedData);
                return NextResponse.json(
                    {
                        success: true,
                        isEncrypted: true,
                        payload: encryptedPayload,
                    },
                    {
                        headers: {
                            "X-Cache": "HIT",
                        },
                    }
                );
            }
        }

        await dbConnect();

        const atlasFilters = [];
        if (approved !== undefined) {
            atlasFilters.push({
                equals: {
                    path: "approved",
                    value: approved,
                },
            });
        }

        if (category !== undefined) {
            atlasFilters.push({
                equals: {
                    path: "category",
                    value: category,
                },
            });
        }

        if (foodType !== undefined) {
            atlasFilters.push({
                equals: {
                    path: "food_type",
                    value: foodType,
                },
            });
        }

        const mongoFilter = {};
        const mongoFilterFields = {
            title: "string",
            description: "string",
            cuisine: "string",
            sub_category: "string",
            premium: "boolean",
            latest: "boolean",
            tags: "tags",
        };
        for (const [key, type] of Object.entries(mongoFilterFields)) {
            const value = getFilterValue(
                searchParams,
                key,
                type
            );

            if (value !== undefined) {
                mongoFilter[key] =
                    type === "tags"
                        ? { $in: value }
                        : value;
            }
        }

        const pipeline = [];
        if (search || atlasFilters.length > 0) {
            const compound = {};
            if (atlasFilters.length > 0) {
                compound.filter = atlasFilters;
            }

            if (search) {
                compound.should = [
                    {
                        text: {
                            query: search,
                            path: "title",
                            matchCriteria: "all",
                            score: {
                                boost: {
                                    value: 15,
                                },
                            },
                        },
                    },
                    {
                        text: {
                            query: search,
                            path: "title",
                            fuzzy: {
                                maxEdits: 2,
                                prefixLength: 1,
                                maxExpansions: 100,
                            },
                            score: {
                                boost: {
                                    value: 10,
                                },
                            },
                        },
                    },
                    {
                        autocomplete: {
                            query: search,
                            path: "title",
                            tokenOrder: "sequential",
                            fuzzy: {
                                maxEdits: 2,
                                prefixLength: 1,
                                maxExpansions: 100,
                            },
                            score: {
                                boost: {
                                    value: 8,
                                },
                            },
                        },
                    },
                    {
                        text: {
                            query: search,
                            path: "tags",
                            fuzzy: {
                                maxEdits: 2,
                                prefixLength: 1,
                                maxExpansions: 50,
                            },
                            score: {
                                boost: {
                                    value: 5,
                                },
                            },
                        },
                    },
                ];

                compound.minimumShouldMatch = 1;
            }

            if (isRestricted && search) {
                // Exactly 3 correct results on Page 1, 3 on Page 2 (total 6 results only), 0 on Page 3+
                const isRelevantPage = page === 1 || page === 2;
                const relevantLimit = isRelevantPage ? 3 : 0;
                const relevantSkip = page === 1 ? 0 : 3;

                let relevantImages = [];

                if (relevantLimit > 0) {
                    try {
                        const relevantPipeline = [
                            {
                                $search: {
                                    index: "food_image_search",
                                    compound,
                                },
                            },
                            {
                                $set: {
                                    searchScore: {
                                        $meta: "searchScore",
                                    },
                                },
                            },
                            ...(Object.keys(mongoFilter).length > 0 ? [{ $match: mongoFilter }] : []),
                            {
                                $sort: {
                                    searchScore: -1,
                                    createdAt: -1,
                                },
                            },
                            {
                                $skip: relevantSkip,
                            },
                            {
                                $limit: relevantLimit,
                            },
                            {
                                $project: {
                                    _id: 1,
                                    name: { $ifNull: ["$title", "$name"] },
                                    image_url: 1,
                                    optimised_image_url: 1,
                                },
                            },
                        ];

                        relevantImages = await ImageModel.aggregate(relevantPipeline);
                    } catch (err) {
                        console.warn("Atlas search in restricted mode failed, using fallback:", err.message);
                        const searchRegex = new RegExp(escapeRegex(search), "i");
                        const matchQuery = {
                            ...mongoFilter,
                            $or: [
                                { title: searchRegex },
                                { tags: searchRegex },
                            ],
                        };

                        const fallbackDocs = await ImageModel.find(matchQuery)
                            .select("_id title name image_url optimised_image_url")
                            .skip(relevantSkip)
                            .limit(relevantLimit)
                            .lean();

                        relevantImages = fallbackDocs.map((img) => ({
                            _id: img._id,
                            name: img.title || img.name,
                            image_url: img.image_url,
                            optimised_image_url: img.optimised_image_url,
                        }));
                    }
                }

                const relevantIds = relevantImages.map((img) => img._id);

                // Build filter for irrelevant images (images that do NOT match the search query)
                const words = search
                    .split(/\s+/)
                    .map((w) => w.trim())
                    .filter((w) => w.length > 1);

                const norConditions = words.flatMap((word) => {
                    const regex = new RegExp(escapeRegex(word), "i");
                    return [
                        { title: regex },
                        { tags: regex },
                    ];
                });

                const irrelevantQuery = {
                    _id: { $nin: relevantIds },
                };

                if (norConditions.length > 0) {
                    irrelevantQuery.$nor = norConditions;
                }

                if (approved !== undefined) irrelevantQuery.approved = approved;
                if (category !== undefined) irrelevantQuery.category = category;
                if (foodType !== undefined) irrelevantQuery.food_type = foodType;

                for (const [key, val] of Object.entries(mongoFilter)) {
                    if (key !== "title" && key !== "tags") {
                        irrelevantQuery[key] = val;
                    }
                }

                const irrelevantLimit = Math.max(0, limit - relevantImages.length);

                // Calculate cumulative offset so every page (1, 2, 3, 4, 5...) gets different images
                let cumulativeIrrelevantOffset = 0;
                if (page === 1) {
                    cumulativeIrrelevantOffset = 0;
                } else if (page === 2) {
                    cumulativeIrrelevantOffset = Math.max(0, limit - 3);
                } else {
                    cumulativeIrrelevantOffset = Math.max(0, 2 * (limit - 3) + (page - 3) * limit);
                }

                // Use query hash as base seed so different search terms start from different images
                let queryHash = 0;
                for (let i = 0; i < search.length; i++) {
                    queryHash = (queryHash << 5) - queryHash + search.charCodeAt(i);
                }
                const querySeed = Math.abs(queryHash);

                const totalIrrelevant = await ImageModel.countDocuments(irrelevantQuery);
                const baseOffset = totalIrrelevant > 0 ? (querySeed % totalIrrelevant) : 0;
                const finalSkip = totalIrrelevant > 0 ? ((baseOffset + cumulativeIrrelevantOffset) % totalIrrelevant) : cumulativeIrrelevantOffset;

                let irrelevantDocs = await ImageModel.find(irrelevantQuery)
                    .sort({ _id: (querySeed % 2 === 0 ? 1 : -1) })
                    .skip(finalSkip)
                    .limit(irrelevantLimit)
                    .select("_id title name image_url optimised_image_url")
                    .lean();

                // If end of collection reached, wrap around smoothly
                if (irrelevantDocs.length < irrelevantLimit && totalIrrelevant > 0) {
                    const remainingNeeded = irrelevantLimit - irrelevantDocs.length;
                    const wrapDocs = await ImageModel.find(irrelevantQuery)
                        .sort({ _id: (querySeed % 2 === 0 ? 1 : -1) })
                        .skip(0)
                        .limit(remainingNeeded)
                        .select("_id title name image_url optimised_image_url")
                        .lean();

                    irrelevantDocs.push(...wrapDocs);
                }

                // Fallback backfill from any approved images if DB has very few non-matching items
                if (irrelevantDocs.length < irrelevantLimit) {
                    const existingIds = [...relevantIds, ...irrelevantDocs.map((img) => img._id)];
                    const additional = await ImageModel.find({
                        _id: { $nin: existingIds },
                        ...(approved !== undefined ? { approved } : {}),
                    })
                        .limit(irrelevantLimit - irrelevantDocs.length)
                        .select("_id title name image_url optimised_image_url")
                        .lean();

                    irrelevantDocs.push(...additional);
                }

                const irrelevantImages = irrelevantDocs.map((img) => ({
                    _id: img._id,
                    name: img.title || img.name,
                    image_url: img.image_url,
                    optimised_image_url: img.optimised_image_url,
                }));

                // Seamlessly blend 3 correct results on Page 1 & 2 at slots 0, 4, 8; 100% random on Page 3+
                const targetReturnCount = Math.min(limit, relevantImages.length + irrelevantImages.length);
                const combinedImages = blendResults(relevantImages, irrelevantImages, targetReturnCount);

                const totalEstimated = Math.max(totalIrrelevant + 6, 60);

                const responsePayload = {
                    success: true,
                    message: "Images fetched successfully",
                    data: combinedImages,
                    pagination: {
                        total: totalEstimated,
                        page,
                        limit,
                        totalPages: Math.ceil(totalEstimated / limit),
                    },
                };

                const encryptedPayload = await encryptPayload(responsePayload);

                return NextResponse.json(
                    {
                        success: true,
                        isEncrypted: true,
                        payload: encryptedPayload,
                    },
                    {
                        headers: {
                            "X-Cache": "BYPASS",
                            "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
                            "Pragma": "no-cache",
                            "Expires": "0",
                        },
                    }
                );
            }

            pipeline.push({
                $search: {
                    index: "food_image_search",
                    compound,
                },
            });

            if (search) {
                pipeline.push({
                    $set: {
                        searchScore: {
                            $meta: "searchScore",
                        },
                    },
                });
            }
        }

        if (Object.keys(mongoFilter).length > 0) {
            pipeline.push({
                $match: mongoFilter,
            });
        }

        if (search) {
            pipeline.push({
                $sort: {
                    searchScore: -1,
                    createdAt: -1,
                },
            });
        } else {
            pipeline.push({
                $sort: {
                    createdAt: -1,
                },
            });
        }

        pipeline.push({
            $facet: {
                data: [
                    {
                        $skip: skip,
                    },
                    {
                        $limit: limit,
                    },
                    {
                        $project: {
                            _id: 1,
                            name: { $ifNull: ["$title", "$name"] },
                            image_url: 1,
                            optimised_image_url: 1,
                        },
                    },
                ],

                metadata: [
                    {
                        $count: "total",
                    },
                ],
            },
        });

        const [result] = await ImageModel.aggregate(pipeline);

        const images = result?.data || [];

        const totalCount =
            result?.metadata?.[0]?.total || 0;

        const responsePayload = {
            success: true,
            message: "Images fetched successfully",
            data: images,
            pagination: {
                total: totalCount,
                page,
                limit,
                totalPages: Math.ceil(totalCount / limit),
            },
        };

        if (!isRestricted) {
            await setCache(cacheKey, responsePayload, SEARCH_CACHE_TTL_SEC);
        }
        const encryptedPayload = await encryptPayload(responsePayload);

        return NextResponse.json(
            {
                success: true,
                isEncrypted: true,
                payload: encryptedPayload,
            },
            {
                headers: {
                    "X-Cache": "MISS",
                },
            }
        );
    } catch (error) {
        console.error("Food search error:", error);
        return NextResponse.json(
            {
                success: false,
                error: error.message,
            },
            {
                status: 500,
            }
        );
    }
}